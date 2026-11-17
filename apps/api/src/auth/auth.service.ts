import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PasswordHasher } from '@nestjs/authentication';
import { effectivePermissions } from '../access-control/permissions.js';
import {
  buildDefaultPaymentMethods,
  buildDefaultRoles,
  DEFAULT_CASH_REGISTER_NAME,
} from '../access-control/role-templates.js';
import { AuditService } from '../audit/audit.service.js';
import { forbidden } from '../common/errors.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { DEFAULT_BRANCH_NAME } from '../branches/branches.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SignInInput, SignUpInput } from './auth.schemas.js';

const INVALID_CREDENTIALS = 'Credenciales inválidas';
const REGISTRATION_CLOSED = () =>
  forbidden('REGISTRATION_CLOSED', 'Este sistema ya tiene su local registrado. Pide a su Dueño que te invite.');

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasher,
    private readonly audit: AuditService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  /**
   * Si se puede registrar un local nuevo. En una instalación de un solo local ("single"), solo
   * mientras no exista ninguno: luego, nadie con acceso al Wi-Fi puede crear otro.
   */
  async registrationOpen(): Promise<boolean> {
    if (this.config.get('REGISTRATION_MODE', { infer: true }) === 'open') {
      return true;
    }
    return (await this.prisma.organization.count()) === 0;
  }

  /**
   * Crea el local, sus roles y medios de pago iniciales, su sucursal Principal (con su primera
   * caja), el usuario y su membresía como Dueño.
   * Todo ocurre en una transacción, incluida la auditoría: si algo falla, no queda nada a medias.
   */
  async signUp(input: SignUpInput, ipAddress?: string): Promise<{ userId: string }> {
    const single = this.config.get('REGISTRATION_MODE', { infer: true }) === 'single';
    if (single && !(await this.registrationOpen())) {
      throw REGISTRATION_CLOSED();
    }
    const [emailTaken, slugTaken] = await Promise.all([
      this.prisma.user.findUnique({ where: { email: input.email }, select: { id: true } }),
      this.prisma.organization.findUnique({ where: { slug: input.slug }, select: { id: true } }),
    ]);
    if (emailTaken) {
      throw new ConflictException('El email ya está registrado');
    }
    if (slugTaken) {
      throw new ConflictException('El identificador del local ya está en uso');
    }

    const passwordHash = await this.hasher.hash(input.password);

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (single) {
          // Dos registros simultáneos en la primera instalación: solo uno puede crear el local.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('restaurant-os:registration'))`;
          if ((await tx.organization.count()) > 0) {
            throw REGISTRATION_CLOSED();
          }
        }
        const organization = await tx.organization.create({
          data: { name: input.organizationName, slug: input.slug },
        });
        await tx.role.createMany({ data: buildDefaultRoles(organization.id) });
        await tx.paymentMethod.createMany({ data: buildDefaultPaymentMethods(organization.id) });
        const ownerRole = await tx.role.findFirstOrThrow({
          where: { organizationId: organization.id, isSystem: true },
        });
        const user = await tx.user.create({
          data: { email: input.email, name: input.name, passwordHash },
        });
        await tx.membership.create({
          data: { organizationId: organization.id, userId: user.id, roleId: ownerRole.id },
        });
        const branch = await tx.branch.create({
          data: { organizationId: organization.id, name: DEFAULT_BRANCH_NAME },
        });
        await tx.cashRegister.create({
          data: { organizationId: organization.id, branchId: branch.id, name: DEFAULT_CASH_REGISTER_NAME },
        });
        await this.audit.record(
          {
            action: 'organization.created',
            organizationId: organization.id,
            actorUserId: user.id,
            entityType: 'organization',
            entityId: organization.id,
            changes: { after: { name: organization.name, slug: organization.slug } },
            ipAddress,
          },
          tx,
        );
        await this.audit.record(
          {
            action: 'branch.created',
            organizationId: organization.id,
            actorUserId: user.id,
            entityType: 'branch',
            entityId: branch.id,
            changes: { after: { name: branch.name } },
            ipAddress,
          },
          tx,
        );
        return { userId: user.id };
      });
    } catch (error) {
      // Dos registros simultáneos con el mismo email o identificador: la base de datos rechaza el segundo.
      if (isUniqueViolation(error)) {
        throw new ConflictException('El email o el identificador del local ya están en uso');
      }
      throw error;
    }
  }

  /**
   * Verifica email y contraseña. Ante cualquier fallo responde el mismo error, y el tiempo
   * de respuesta es similar exista o no el email (el hasher compara contra un hash ficticio).
   */
  async verifyCredentials(input: SignInInput): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true, passwordHash: true, isActive: true },
    });
    const valid = await this.hasher.verify(input.password, user?.passwordHash);
    if (!user || !valid || !user.isActive) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (this.hasher.needsRehash(user.passwordHash)) {
      // Parámetros de hash más fuertes que los guardados: se actualiza aprovechando que tenemos la contraseña.
      const passwordHash = await this.hasher.hash(input.password);
      await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
    }
    return user.id;
  }

  /** Datos del usuario y de sus locales, con el rol y los permisos efectivos en cada uno. */
  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        memberships: {
          select: {
            status: true,
            organization: { select: { id: true, name: true, slug: true, status: true } },
            role: { select: { id: true, name: true, isSystem: true, permissions: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      organizations: user.memberships.map(({ status, organization, role }) => ({
        ...organization,
        membershipStatus: status,
        role: { id: role.id, name: role.name, isSystem: role.isSystem },
        permissions: effectivePermissions(role),
      })),
    };
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}
