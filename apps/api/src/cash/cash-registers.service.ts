import { Injectable, NotFoundException } from '@nestjs/common';
import { assertBranchAccess } from '../access-control/branch-access.js';
import type { Tenant } from '../access-control/tenant.js';
import { auditDiff } from '../audit/audit-diff.js';
import { AuditService } from '../audit/audit.service.js';
import { conflict, isUniqueViolation } from '../common/errors.js';
import { isUuid } from '../common/uuid.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateCashRegisterInput, UpdateCashRegisterInput } from './cash.schemas.js';

const NOT_FOUND = 'Caja no encontrada';
const DUPLICATE = 'Ya existe una caja con ese nombre en la sucursal';

/** Cajas de una sucursal. Cada sucursal tiene las que quiera ("Caja 1", "Barra"…). */
@Injectable()
export class CashRegistersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Cajas de la sucursal, con su turno abierto si lo tienen (sin montos: eso es supervisión). */
  async list(tenant: Tenant, branchId: string) {
    await findBranch(this.prisma, tenant, branchId);
    const registers = await this.prisma.cashRegister.findMany({
      where: { organizationId: tenant.organizationId, branchId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      include: {
        sessions: {
          where: { status: 'OPEN' },
          select: { id: true, openedAt: true, openedBy: { select: { id: true, name: true } } },
        },
      },
    });
    // Lo que quedó en el cajón en el último cierre de cada caja, para sugerirlo como fondo.
    const lastClosings = await this.prisma.cashSession.findMany({
      where: { organizationId: tenant.organizationId, branchId, status: 'CLOSED' },
      orderBy: { closedAt: 'desc' },
      distinct: ['registerId'],
      select: { registerId: true, cashLeftInDrawer: true },
    });
    const leftByRegister = new Map(lastClosings.map((closing) => [closing.registerId, closing.cashLeftInDrawer]));
    return registers.map((register) => ({
      id: register.id,
      name: register.name,
      isActive: register.isActive,
      openSession: register.sessions.at(0) ?? null,
      /** Fondo sugerido al abrir: el efectivo que quedó en el cajón al cerrar el turno anterior. */
      suggestedOpeningFloat: leftByRegister.get(register.id) ?? null,
      createdAt: register.createdAt,
      updatedAt: register.updatedAt,
    }));
  }

  async create(tenant: Tenant, branchId: string, input: CreateCashRegisterInput, actorUserId: string, ipAddress?: string) {
    const organizationId = tenant.organizationId;
    await findBranch(this.prisma, tenant, branchId);
    try {
      const register = await this.prisma.$transaction(async (tx) => {
        await assertNameFree(tx, branchId, input.name);
        const created = await tx.cashRegister.create({ data: { organizationId, branchId, name: input.name } });
        await this.audit.record(
          {
            action: 'cash_register.created',
            organizationId,
            actorUserId,
            entityType: 'cash_register',
            entityId: created.id,
            changes: { after: { branchId, name: created.name } },
            ipAddress,
          },
          tx,
        );
        return created;
      });
      return { id: register.id, name: register.name, isActive: register.isActive, openSession: null, suggestedOpeningFloat: null };
    } catch (error) {
      throw isUniqueViolation(error) ? conflict('CASH_REGISTER_NAME_TAKEN', DUPLICATE) : error;
    }
  }

  /** Renombra la caja o la archiva (isActive: false). No se archiva con un turno abierto. */
  async update(
    tenant: Tenant,
    branchId: string,
    registerId: string,
    input: UpdateCashRegisterInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    const organizationId = tenant.organizationId;
    assertBranchAccess(tenant, branchId);
    if (!isUuid(registerId)) {
      throw new NotFoundException(NOT_FOUND);
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        const before = await tx.cashRegister.findFirst({ where: { id: registerId, organizationId, branchId } });
        if (!before) {
          throw new NotFoundException(NOT_FOUND);
        }
        if (input.name !== undefined) {
          await assertNameFree(tx, branchId, input.name, before.id);
        }
        if (input.isActive === false) {
          const open = await tx.cashSession.count({ where: { registerId: before.id, status: 'OPEN' } });
          if (open > 0) {
            throw conflict('REGISTER_HAS_OPEN_SESSION', 'La caja tiene un turno abierto: ciérralo antes de archivarla');
          }
        }
        const after = await tx.cashRegister.update({ where: { id: before.id }, data: input });
        const fields = ['name', 'isActive'] as const;
        const changes = auditDiff(
          { name: before.name, isActive: before.isActive },
          { name: after.name, isActive: after.isActive },
          fields,
        );
        if (changes) {
          await this.audit.record(
            {
              action: 'cash_register.updated',
              organizationId,
              actorUserId,
              entityType: 'cash_register',
              entityId: after.id,
              changes,
              ipAddress,
            },
            tx,
          );
        }
      });
    } catch (error) {
      throw isUniqueViolation(error) ? conflict('CASH_REGISTER_NAME_TAKEN', DUPLICATE) : error;
    }
    const registers = await this.list(tenant, branchId);
    return registers.find((register) => register.id === registerId);
  }
}

/** La sucursal, si el usuario tiene acceso y es del local; si no, 404. */
export async function findBranch(client: Prisma.TransactionClient, tenant: Tenant, branchId: string) {
  assertBranchAccess(tenant, branchId);
  const branch = await client.branch.findFirst({
    where: { id: branchId, organizationId: tenant.organizationId },
    select: { id: true },
  });
  if (!branch) {
    throw new NotFoundException('Sucursal no encontrada');
  }
  return branch;
}

/** Sin distinguir mayúsculas, dentro de la sucursal. */
async function assertNameFree(tx: Prisma.TransactionClient, branchId: string, name: string, exceptId?: string) {
  const taken = await tx.cashRegister.findFirst({
    where: { branchId, name: { equals: name, mode: 'insensitive' }, ...(exceptId && { id: { not: exceptId } }) },
    select: { id: true },
  });
  if (taken) {
    throw conflict('CASH_REGISTER_NAME_TAKEN', DUPLICATE);
  }
}
