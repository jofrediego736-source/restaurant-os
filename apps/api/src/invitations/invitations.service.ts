import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { Tenant } from '../access-control/tenant.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { conflict, gone, isUniqueViolation } from '../common/errors.js';
import { generateToken, hashToken } from '../common/tokens.js';
import { isUuid } from '../common/uuid.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertCanGrant } from '../roles/roles.service.js';
import type { AcceptInvitationInput, CreateInvitationInput } from './invitations.schemas.js';

/** Vigencia de una invitación. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const INVALID = () => gone('INVITATION_INVALID', 'La invitación no es válida o ya no está disponible');
const NOT_FOUND = 'Invitación no encontrada';

/** Condición de una invitación que todavía se puede aceptar o revocar. */
const pending = (): Prisma.InvitationWhereInput => ({
  acceptedAt: null,
  revokedAt: null,
  expiresAt: { gt: new Date() },
});

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly hasher: PasswordHasher,
  ) {}

  /**
   * Crea una invitación y devuelve su token una sola vez. Una invitación pendiente
   * anterior al mismo email queda revocada (la nueva la reemplaza).
   */
  async create(tenant: Tenant, input: CreateInvitationInput, ipAddress?: string) {
    const token = generateToken();
    const invitation = await this.prisma.$transaction(async (tx) => {
      const role = await tx.role.findFirst({ where: { id: input.roleId, organizationId: tenant.organizationId } });
      if (!role) {
        throw new BadRequestException('El rol indicado no existe en el local');
      }
      assertCanGrant(tenant.role, role);

      const allBranches = input.allBranches ?? input.branchIds === undefined;
      const branchIds = allBranches ? [] : [...new Set(input.branchIds ?? [])];
      if (!allBranches && branchIds.length === 0) {
        throw new BadRequestException('Asigna al menos una sucursal, o acceso a todas');
      }
      if (branchIds.length > 0) {
        const found = await tx.branch.count({
          where: { id: { in: branchIds }, organizationId: tenant.organizationId, isActive: true },
        });
        if (found !== branchIds.length) {
          throw new BadRequestException('Alguna de las sucursales indicadas no existe o está archivada');
        }
      }

      const alreadyMember = await tx.membership.count({
        where: { organizationId: tenant.organizationId, user: { email: input.email } },
      });
      if (alreadyMember > 0) {
        throw conflict('ALREADY_MEMBER', 'Esa persona ya es miembro del local');
      }

      await tx.invitation.updateMany({
        where: { organizationId: tenant.organizationId, email: input.email, ...pending() },
        data: { revokedAt: new Date() },
      });
      const created = await tx.invitation.create({
        data: {
          organizationId: tenant.organizationId,
          email: input.email,
          roleId: role.id,
          allBranches,
          branchIds,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
          invitedByUserId: tenant.userId,
        },
        include: { role: { select: { id: true, name: true } } },
      });
      await this.audit.record(
        {
          action: 'member.invited',
          organizationId: tenant.organizationId,
          actorUserId: tenant.userId,
          entityType: 'invitation',
          entityId: created.id,
          changes: { after: { email: created.email, roleName: role.name, allBranches, branchIds } },
          ipAddress,
        },
        tx,
      );
      return created;
    });
    return { invitation: toResponse(invitation), token, acceptPath: `/invitations/${token}` };
  }

  /** Invitaciones pendientes del local (nunca incluyen el token). */
  async list(tenant: Tenant) {
    const invitations = await this.prisma.invitation.findMany({
      where: { organizationId: tenant.organizationId, ...pending() },
      include: { role: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return invitations.map(toResponse);
  }

  async revoke(tenant: Tenant, invitationId: string, ipAddress?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const invitation = isUuid(invitationId)
        ? await tx.invitation.findFirst({
            where: { id: invitationId, organizationId: tenant.organizationId, ...pending() },
            include: { role: true },
          })
        : null;
      if (!invitation) {
        throw new NotFoundException(NOT_FOUND);
      }
      assertCanGrant(tenant.role, invitation.role);
      const { count } = await tx.invitation.updateMany({
        where: { id: invitation.id, ...pending() },
        data: { revokedAt: new Date() },
      });
      if (count === 0) {
        throw new NotFoundException(NOT_FOUND);
      }
      await this.audit.record(
        {
          action: 'invitation.revoked',
          organizationId: tenant.organizationId,
          actorUserId: tenant.userId,
          entityType: 'invitation',
          entityId: invitation.id,
          changes: { before: { email: invitation.email, roleName: invitation.role.name } },
          ipAddress,
        },
        tx,
      );
    });
  }

  /** Lo que ve el invitado antes de aceptar. Cualquier enlace no válido responde igual (410). */
  async preview(token: string) {
    const invitation = await this.prisma.invitation.findFirst({
      where: { tokenHash: hashToken(token), ...pending() },
      include: {
        organization: { select: { name: true, status: true } },
        role: { select: { name: true } },
      },
    });
    if (!invitation || invitation.organization.status !== 'ACTIVE') {
      throw INVALID();
    }
    const account = await this.prisma.user.count({ where: { email: invitation.email } });
    return {
      organization: { name: invitation.organization.name },
      role: { name: invitation.role.name },
      email: invitation.email,
      expiresAt: invitation.expiresAt,
      accountExists: account > 0,
    };
  }

  /**
   * Acepta una invitación. Con cuenta nueva crea el usuario; con cuenta existente exige haber
   * iniciado sesión con esa misma cuenta. Devuelve el usuario y si hay que iniciarle sesión.
   */
  async accept(
    token: string,
    input: AcceptInvitationInput,
    currentUser: AuthUser | null,
    ipAddress?: string,
  ): Promise<{ userId: string; signIn: boolean }> {
    const tokenHash = hashToken(token);
    const preliminary = await this.prisma.invitation.findFirst({ where: { tokenHash, ...pending() } });
    if (!preliminary) {
      throw INVALID();
    }
    const existing = await this.prisma.user.findUnique({ where: { email: preliminary.email } });
    if (existing && currentUser?.id !== existing.id) {
      throw conflict('SIGN_IN_REQUIRED', `Inicia sesión con ${preliminary.email} para aceptar la invitación`);
    }
    if (!existing && (input.name === undefined || input.password === undefined)) {
      throw new BadRequestException('Indica tu nombre y una contraseña para crear tu cuenta');
    }
    // El hash es lento a propósito: se calcula antes de abrir la transacción.
    const passwordHash = !existing && input.password ? await this.hasher.hash(input.password) : null;

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Reclama la invitación con una sola sentencia condicional: de dos aceptaciones simultáneas, solo una gana.
        const { count } = await tx.invitation.updateMany({
          where: { id: preliminary.id, ...pending() },
          data: { acceptedAt: new Date() },
        });
        if (count === 0) {
          throw INVALID();
        }
        const invitation = await tx.invitation.findUniqueOrThrow({
          where: { id: preliminary.id },
          include: { organization: { select: { status: true } } },
        });
        if (invitation.organization.status !== 'ACTIVE') {
          throw INVALID();
        }

        const userId = existing
          ? existing.id
          : (
              await tx.user.create({
                data: { email: invitation.email, name: input.name as string, passwordHash: passwordHash as string },
              })
            ).id;

        const alreadyMember = await tx.membership.count({
          where: { organizationId: invitation.organizationId, userId },
        });
        if (alreadyMember > 0) {
          throw conflict('ALREADY_MEMBER', 'Ya eres miembro de este local');
        }

        const activeBranches = invitation.allBranches
          ? []
          : await tx.branch.findMany({
              where: { id: { in: invitation.branchIds }, organizationId: invitation.organizationId, isActive: true },
              select: { id: true },
            });
        if (!invitation.allBranches && activeBranches.length === 0) {
          throw conflict(
            'INVITATION_BRANCHES_GONE',
            'Las sucursales de esta invitación ya no están disponibles: pide una nueva invitación',
          );
        }

        const membership = await tx.membership.create({
          data: {
            organizationId: invitation.organizationId,
            userId,
            roleId: invitation.roleId,
            allBranches: invitation.allBranches,
          },
        });
        if (activeBranches.length > 0) {
          await tx.membershipBranch.createMany({
            data: activeBranches.map((branch) => ({
              organizationId: invitation.organizationId,
              membershipId: membership.id,
              branchId: branch.id,
            })),
          });
        }
        await tx.invitation.update({ where: { id: invitation.id }, data: { acceptedByUserId: userId } });
        await this.audit.record(
          {
            action: 'invitation.accepted',
            organizationId: invitation.organizationId,
            actorUserId: userId,
            entityType: 'invitation',
            entityId: invitation.id,
            changes: { after: { membershipId: membership.id, newAccount: !existing } },
            ipAddress,
          },
          tx,
        );
        return { userId, signIn: !existing };
      });
    } catch (error) {
      // Otra petición creó la misma cuenta entretanto.
      throw isUniqueViolation(error) ? INVALID() : error;
    }
  }
}

function toResponse(invitation: {
  id: string;
  email: string;
  allBranches: boolean;
  branchIds: string[];
  expiresAt: Date;
  createdAt: Date;
  role: { id: string; name: string };
}) {
  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    allBranches: invitation.allBranches,
    branchIds: invitation.branchIds,
    expiresAt: invitation.expiresAt,
    createdAt: invitation.createdAt,
  };
}
