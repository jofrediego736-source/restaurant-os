import { Injectable, NotFoundException } from '@nestjs/common';
import { hasPermission, PERMISSIONS } from '../access-control/permissions.js';
import type { Tenant } from '../access-control/tenant.js';
import { AuditService } from '../audit/audit.service.js';
import { badRequest, conflict, forbidden, isUniqueViolation } from '../common/errors.js';
import { isUuid } from '../common/uuid.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { findBranch } from './cash-registers.service.js';
import { computeSessionTotals, type SessionTotals } from './cash-totals.js';
import type {
  CashMovementInput,
  CloseCashSessionInput,
  ListCashSessionsQuery,
  OpenCashSessionInput,
} from './cash.schemas.js';

const NOT_FOUND = 'Turno de caja no encontrado';

const SESSION_DETAIL = {
  register: { select: { id: true, name: true } },
  openedBy: { select: { id: true, name: true } },
  closedBy: { select: { id: true, name: true } },
  movements: {
    orderBy: { id: 'asc' },
    include: { createdBy: { select: { id: true, name: true } } },
  },
  payments: {
    select: {
      amount: true,
      tipAmount: true,
      voidedAt: true,
      method: { select: { id: true, name: true, kind: true } },
    },
  },
} satisfies Prisma.CashSessionInclude;

type SessionWithDetail = Prisma.CashSessionGetPayload<{ include: typeof SESSION_DETAIL }>;

/** Turnos de caja: apertura, movimientos de efectivo y consulta (con cierre ciego). */
@Injectable()
export class CashSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Abre un turno en una caja. Una caja no puede tener dos turnos abiertos (409). */
  async open(tenant: Tenant, branchId: string, input: OpenCashSessionInput, actorUserId: string, ipAddress?: string) {
    const organizationId = tenant.organizationId;
    await findBranch(this.prisma, tenant, branchId);
    let sessionId: string;
    try {
      sessionId = await this.prisma.$transaction(async (tx) => {
        const register = await tx.cashRegister.findFirst({ where: { id: input.registerId, organizationId, branchId } });
        if (!register) {
          throw new NotFoundException('Caja no encontrada');
        }
        if (!register.isActive) {
          throw conflict('CASH_REGISTER_INACTIVE', `"${register.name}" está archivada: no se puede abrir`);
        }
        const session = await tx.cashSession.create({
          data: {
            organizationId,
            branchId,
            registerId: register.id,
            openRegisterId: register.id,
            openingFloat: input.openingFloat,
            openingNotes: input.notes ? input.notes : null,
            openedByUserId: actorUserId,
          },
        });
        await this.audit.record(
          {
            action: 'cash_session.opened',
            organizationId,
            actorUserId,
            entityType: 'cash_session',
            entityId: session.id,
            changes: { after: { registerId: register.id, openingFloat: input.openingFloat } },
            ipAddress,
          },
          tx,
        );
        return session.id;
      });
    } catch (error) {
      // open_register_id es único: dos aperturas simultáneas de la misma caja, solo una gana.
      if (isUniqueViolation(error)) {
        throw conflict('REGISTER_ALREADY_OPEN', 'Esta caja ya tiene un turno abierto');
      }
      throw error;
    }
    return this.get(tenant, branchId, sessionId);
  }

  /** Turnos de la sucursal, del más reciente al más antiguo. Los montos solo se ven en el detalle. */
  async list(tenant: Tenant, branchId: string, { status, registerId, limit, before }: ListCashSessionsQuery) {
    assertCanSeeSessions(tenant);
    await findBranch(this.prisma, tenant, branchId);
    const rows = await this.prisma.cashSession.findMany({
      where: {
        organizationId: tenant.organizationId,
        branchId,
        ...(status && { status }),
        ...(registerId && { registerId }),
        ...(before && { id: { lt: before } }),
      },
      orderBy: { id: 'desc' },
      take: limit + 1,
      include: {
        register: { select: { id: true, name: true } },
        openedBy: { select: { id: true, name: true } },
        closedBy: { select: { id: true, name: true } },
      },
    });
    const canSeeAmounts = hasPermission(tenant.role, PERMISSIONS.CASH_VIEW);
    const items = rows.slice(0, limit).map((session) => ({
      id: session.id,
      register: session.register,
      status: session.status,
      openedBy: session.openedBy,
      openedAt: session.openedAt,
      closedBy: session.closedBy,
      closedAt: session.closedAt,
      // Historial de cierres: los montos solo para quien supervisa.
      ...(canSeeAmounts && {
        countedCash: session.countedCash,
        expectedCash: session.expectedCash,
        difference: session.difference,
      }),
    }));
    return { items, nextCursor: rows.length > limit ? items.at(-1)?.id ?? null : null };
  }

  /**
   * Detalle del turno. Cierre ciego: lo esperado y los totales solo los ve quien tiene
   * cash.view; quien solo opera la caja cuenta el efectivo sin saber cuánto debería haber.
   */
  async get(tenant: Tenant, branchId: string, sessionId: string) {
    assertCanSeeSessions(tenant);
    await findBranch(this.prisma, tenant, branchId);
    if (!isUuid(sessionId)) {
      throw new NotFoundException(NOT_FOUND);
    }
    const session = await this.prisma.cashSession.findFirst({
      where: { id: sessionId, organizationId: tenant.organizationId, branchId },
      include: SESSION_DETAIL,
    });
    if (!session) {
      throw new NotFoundException(NOT_FOUND);
    }
    return toResponse(session, hasPermission(tenant.role, PERMISSIONS.CASH_VIEW));
  }

  /** Entrada o salida de efectivo que no es una venta (retiro a caja fuerte, sencillo…). */
  async addMovement(
    tenant: Tenant,
    branchId: string,
    sessionId: string,
    input: CashMovementInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    const organizationId = tenant.organizationId;
    await findBranch(this.prisma, tenant, branchId);
    if (!isUuid(sessionId)) {
      throw new NotFoundException(NOT_FOUND);
    }
    await this.prisma.$transaction(async (tx) => {
      // Bloquea la fila del turno: un cierre simultáneo espera a que este movimiento termine.
      const [session] = await tx.$queryRaw<{ id: string; status: string }[]>`
        SELECT id, status FROM cash_sessions
        WHERE id = ${sessionId}::uuid AND organization_id = ${organizationId}::uuid AND branch_id = ${branchId}::uuid
        FOR UPDATE`;
      if (!session) {
        throw new NotFoundException(NOT_FOUND);
      }
      if (session.status !== 'OPEN') {
        throw conflict('CASH_SESSION_CLOSED', 'El turno de caja ya está cerrado');
      }
      const movement = await tx.cashMovement.create({
        data: { organizationId, sessionId, type: input.type, amount: input.amount, reason: input.reason, createdByUserId: actorUserId },
      });
      await this.audit.record(
        {
          action: 'cash_movement.recorded',
          organizationId,
          actorUserId,
          entityType: 'cash_session',
          entityId: sessionId,
          changes: { after: { movementId: movement.id, type: input.type, amount: input.amount, reason: input.reason } },
          ipAddress,
        },
        tx,
      );
    });
    return this.get(tenant, branchId, sessionId);
  }

  /**
   * Cierra el turno: con el efectivo contado calcula lo esperado y la diferencia, y guarda un
   * resumen que ya no cambia. Bloquea la fila del turno, así un pago o movimiento simultáneo
   * queda dentro del cierre (si llegó antes) o es rechazado (si llegó después).
   */
  async close(
    tenant: Tenant,
    branchId: string,
    sessionId: string,
    input: CloseCashSessionInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    const organizationId = tenant.organizationId;
    await findBranch(this.prisma, tenant, branchId);
    if (!isUuid(sessionId)) {
      throw new NotFoundException(NOT_FOUND);
    }
    await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string; status: string }[]>`
        SELECT id, status FROM cash_sessions
        WHERE id = ${sessionId}::uuid AND organization_id = ${organizationId}::uuid AND branch_id = ${branchId}::uuid
        FOR UPDATE`;
      if (!locked) {
        throw new NotFoundException(NOT_FOUND);
      }
      if (locked.status !== 'OPEN') {
        throw conflict('CASH_SESSION_CLOSED', 'El turno de caja ya está cerrado');
      }
      const session = await tx.cashSession.findUniqueOrThrow({ where: { id: sessionId }, include: SESSION_DETAIL });
      const totals = computeSessionTotals(session.openingFloat, session.payments, session.movements);
      const difference = input.countedCash - totals.expectedCash;
      const notes = input.notes ? input.notes : null;
      if (difference !== 0 && !notes) {
        throw badRequest(
          'CLOSING_NOTES_REQUIRED',
          `La caja no cuadra (${difference > 0 ? 'sobran' : 'faltan'} $${Math.abs(difference)}): explica la diferencia en el comentario`,
        );
      }
      await tx.cashSession.update({
        where: { id: sessionId },
        data: {
          status: 'CLOSED',
          openRegisterId: null,
          closedByUserId: actorUserId,
          closedAt: new Date(),
          countedCash: input.countedCash,
          expectedCash: totals.expectedCash,
          difference,
          closingNotes: notes,
          cashLeftInDrawer: input.cashLeftInDrawer ?? null,
          summary: totals as unknown as Prisma.InputJsonObject,
        },
      });
      await this.audit.record(
        {
          action: 'cash_session.closed',
          organizationId,
          actorUserId,
          entityType: 'cash_session',
          entityId: sessionId,
          changes: {
            after: { countedCash: input.countedCash, expectedCash: totals.expectedCash, difference, notes },
          },
          ipAddress,
        },
        tx,
      );
    });
    return this.get(tenant, branchId, sessionId);
  }
}

/** Ver turnos exige operar la caja (cash.operate) o supervisarla (cash.view). */
function assertCanSeeSessions(tenant: Tenant): void {
  if (!hasPermission(tenant.role, PERMISSIONS.CASH_OPERATE) && !hasPermission(tenant.role, PERMISSIONS.CASH_VIEW)) {
    throw forbidden('PERMISSION_DENIED', 'No tienes permiso para realizar esta acción');
  }
}

function toResponse(session: SessionWithDetail, canSeeTotals: boolean) {
  const base = {
    id: session.id,
    branchId: session.branchId,
    register: session.register,
    status: session.status,
    openingFloat: session.openingFloat,
    openingNotes: session.openingNotes,
    openedBy: session.openedBy,
    openedAt: session.openedAt,
    movements: session.movements.map((movement) => ({
      id: movement.id,
      type: movement.type,
      amount: movement.amount,
      reason: movement.reason,
      createdBy: movement.createdBy,
      createdAt: movement.createdAt,
    })),
  };
  if (session.status === 'CLOSED') {
    // Ya cerrado, el cierre ciego terminó: quien cerró ve la diferencia y el resumen guardado.
    return {
      ...base,
      closing: {
        closedBy: session.closedBy,
        closedAt: session.closedAt,
        countedCash: session.countedCash,
        expectedCash: session.expectedCash,
        difference: session.difference,
        notes: session.closingNotes,
        cashLeftInDrawer: session.cashLeftInDrawer,
      },
      totals: session.summary as unknown as SessionTotals,
    };
  }
  if (!canSeeTotals) {
    return { ...base, closing: null, totals: null };
  }
  return {
    ...base,
    closing: null,
    totals: computeSessionTotals(session.openingFloat, session.payments, session.movements),
  };
}
