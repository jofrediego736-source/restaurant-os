import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tenant } from '../access-control/tenant.js';
import { AuditService } from '../audit/audit.service.js';
import { conflict, isUniqueViolation } from '../common/errors.js';
import { assertIdempotencyKey, idempotencyKeyReused, requestHash as hashRequest } from '../common/idempotency.js';
import { isUuid } from '../common/uuid.js';
import type { OrderStatus, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { businessDate, fromDateColumn, toDateColumn } from './business-date.js';
import { canAdvance, canCancel, type AdvanceStatus } from './order-status.js';
import { OrderPricingService } from './order-pricing.service.js';
import type {
  AdvanceOrderInput,
  CancelOrderInput,
  CreateOrderInput,
  ListOrdersQuery,
  QuoteOrderInput,
} from './orders.schemas.js';

const BRANCH_NOT_FOUND = 'Sucursal no encontrada';
const ORDER_NOT_FOUND = 'Pedido no encontrado';

const ORDER_DETAIL = {
  createdBy: { select: { id: true, name: true } },
  items: {
    orderBy: { position: 'asc' },
    include: { modifiers: { orderBy: { position: 'asc' } } },
  },
  statusChanges: {
    orderBy: { id: 'asc' },
    include: { changedBy: { select: { id: true, name: true } } },
  },
  payments: {
    orderBy: { id: 'asc' },
    include: {
      method: { select: { id: true, name: true, kind: true } },
      receivedBy: { select: { id: true, name: true } },
      voidedBy: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.OrderInclude;

type OrderWithDetail = Prisma.OrderGetPayload<{ include: typeof ORDER_DETAIL }>;



@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: OrderPricingService,
    private readonly audit: AuditService,
  ) {}

  /** Calcula el total con las mismas reglas que al crear el pedido, sin guardar nada. */
  async quote(tenant: Tenant, branchId: string, input: QuoteOrderInput) {
    await this.findOrderingBranch(tenant, branchId);
    return this.pricing.price(this.prisma, tenant.organizationId, branchId, input.items);
  }

  /**
   * Crea un pedido. La clave `Idempotency-Key` hace seguro reintentar: la misma clave con el
   * mismo contenido devuelve el pedido ya creado; con otro contenido, 422.
   */
  async create(
    tenant: Tenant,
    branchId: string,
    input: CreateOrderInput,
    idempotencyKey: string | undefined,
    actorUserId: string,
    ipAddress?: string,
  ) {
    assertIdempotencyKey(idempotencyKey);
    const organizationId = tenant.organizationId;
    const branch = await this.findAccessibleBranch(tenant, branchId);
    const requestHash = hashRequest({ branchId, input });

    // Un reintento devuelve el pedido ya creado, aunque la sucursal haya pausado los pedidos después.
    const replay = await this.findReplay(organizationId, idempotencyKey, requestHash);
    if (replay) {
      return replay;
    }
    assertAcceptingOrders(branch);

    try {
      const orderId = await this.prisma.$transaction(async (tx) => {
        const priced = await this.pricing.price(tx, organizationId, branchId, input.items);
        const date = businessDate(branch.organization.timezone);
        const number = await nextOrderNumber(tx, organizationId, branchId, date);
        const order = await tx.order.create({
          data: {
            organizationId,
            branchId,
            number,
            businessDate: toDateColumn(date),
            type: input.type,
            tableLabel: input.tableLabel || null,
            contactName: input.contactName || null,
            contactPhone: input.contactPhone || null,
            notes: input.notes || null,
            subtotal: priced.subtotal,
            total: priced.total,
            idempotencyKey,
            requestHash,
            createdByUserId: actorUserId,
          },
        });
        const items = await tx.orderItem.createManyAndReturn({
          data: priced.items.map((item, position) => ({
            organizationId,
            orderId: order.id,
            productId: item.productId,
            productName: item.productName,
            unitPrice: item.unitPrice,
            optionsPrice: item.optionsPrice,
            quantity: item.quantity,
            lineTotal: item.lineTotal,
            notes: item.notes,
            position,
          })),
          select: { id: true, position: true },
        });
        const itemIdByPosition = new Map(items.map((item) => [item.position, item.id]));
        const modifiers = priced.items.flatMap((item, position) =>
          item.modifiers.map((modifier, modifierPosition) => ({
            organizationId,
            orderItemId: itemIdByPosition.get(position) as string,
            ...modifier,
            position: modifierPosition,
          })),
        );
        if (modifiers.length > 0) {
          await tx.orderItemModifier.createMany({ data: modifiers });
        }
        await tx.orderStatusChange.create({
          data: { organizationId, orderId: order.id, toStatus: 'RECEIVED', changedByUserId: actorUserId },
        });
        await this.audit.record(
          {
            action: 'order.created',
            organizationId,
            actorUserId,
            entityType: 'order',
            entityId: order.id,
            changes: { after: { branchId, number, businessDate: date, type: input.type, total: priced.total } },
            ipAddress,
          },
          tx,
        );
        return order.id;
      });
      return this.get(tenant, branchId, orderId);
    } catch (error) {
      // Dos peticiones simultáneas con la misma clave: la segunda devuelve el pedido de la primera.
      if (isUniqueViolation(error)) {
        const concurrent = await this.findReplay(organizationId, idempotencyKey, requestHash);
        if (concurrent) {
          return concurrent;
        }
      }
      throw error;
    }
  }

  /** Pedidos de la sucursal, del más reciente al más antiguo, paginados por cursor (`before` = id). */
  async list(tenant: Tenant, branchId: string, { status, payment, date, limit, before, include }: ListOrdersQuery) {
    const withItems = include === 'items';
    await this.findAccessibleBranch(tenant, branchId);
    const rows = await this.prisma.order.findMany({
      where: {
        organizationId: tenant.organizationId,
        branchId,
        ...(status && { status: { in: status } }),
        ...(payment && this.paymentFilter(payment)),
        ...(date && { businessDate: toDateColumn(date) }),
        ...(before && { id: { lt: before } }),
      },
      orderBy: { id: 'desc' },
      take: limit + 1,
      include: { _count: { select: { items: true } } },
    });
    const page = rows.slice(0, limit);
    const itemsByOrder = withItems ? await this.kitchenItems(tenant.organizationId, page.map((order) => order.id)) : null;
    const items = page.map((order) => ({
      id: order.id,
      number: order.number,
      businessDate: fromDateColumn(order.businessDate),
      type: order.type,
      status: order.status,
      tableLabel: order.tableLabel,
      contactName: order.contactName,
      total: order.total,
      paidAmount: order.paidAmount,
      paymentStatus: paymentStatus(order),
      itemCount: order._count.items,
      createdAt: order.createdAt,
      ...(itemsByOrder && { notes: order.notes, items: itemsByOrder.get(order.id) ?? [] }),
    }));
    return { items, nextCursor: rows.length > limit ? items.at(-1)?.id ?? null : null };
  }

  async get(tenant: Tenant, branchId: string, orderId: string) {
    await this.findAccessibleBranch(tenant, branchId);
    if (!isUuid(orderId)) {
      throw new NotFoundException(ORDER_NOT_FOUND);
    }
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, organizationId: tenant.organizationId, branchId },
      include: ORDER_DETAIL,
    });
    if (!order) {
      throw new NotFoundException(ORDER_NOT_FOUND);
    }
    return orderResponse(order);
  }

  /** Avanza el pedido al estado siguiente (en preparación, listo, entregado). */
  async advance(
    tenant: Tenant,
    branchId: string,
    orderId: string,
    input: AdvanceOrderInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    return this.changeStatus(tenant, branchId, orderId, input.status, null, actorUserId, ipAddress);
  }

  /** Cancela el pedido con un motivo, si aún no se ha entregado. */
  async cancel(
    tenant: Tenant,
    branchId: string,
    orderId: string,
    input: CancelOrderInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    return this.changeStatus(tenant, branchId, orderId, 'CANCELLED', input.reason, actorUserId, ipAddress);
  }

  /**
   * Cambia el estado con una escritura condicional ("solo si sigue en el estado que leí"):
   * si dos personas actúan a la vez sobre el mismo pedido, la segunda recibe 409 en vez de
   * pisar el cambio de la primera.
   */
  private async changeStatus(
    tenant: Tenant,
    branchId: string,
    orderId: string,
    to: AdvanceStatus | 'CANCELLED',
    reason: string | null,
    actorUserId: string,
    ipAddress?: string,
  ) {
    await this.findAccessibleBranch(tenant, branchId);
    if (!isUuid(orderId)) {
      throw new NotFoundException(ORDER_NOT_FOUND);
    }
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, organizationId, branchId },
        select: { id: true, status: true, number: true, paidAmount: true },
      });
      if (!order) {
        throw new NotFoundException(ORDER_NOT_FOUND);
      }
      if (to === 'CANCELLED' && order.paidAmount > 0) {
        throw conflict(
          'ORDER_HAS_PAYMENTS',
          `El pedido #${order.number} tiene pagos registrados: anúlalos antes de cancelarlo`,
        );
      }
      const allowed = to === 'CANCELLED' ? canCancel(order.status) : canAdvance(order.status, to);
      if (!allowed) {
        throw conflict(
          'INVALID_STATUS_TRANSITION',
          `El pedido #${order.number} está ${STATUS_LABEL[order.status]}: no se puede pasar a ${STATUS_LABEL[to]}`,
        );
      }
      // Al cancelar, además, solo si sigue sin pagos (un pago simultáneo no puede colarse).
      const { count } = await tx.order.updateMany({
        where: { id: order.id, status: order.status, ...(to === 'CANCELLED' && { paidAmount: 0 }) },
        data: { status: to },
      });
      if (count === 0) {
        throw conflict(
          'ORDER_STATUS_CHANGED',
          'Otra persona cambió el pedido recién (su estado o sus pagos): recarga e inténtalo de nuevo',
        );
      }
      await tx.orderStatusChange.create({
        data: { organizationId, orderId: order.id, fromStatus: order.status, toStatus: to, reason, changedByUserId: actorUserId },
      });
      await this.audit.record(
        {
          action: to === 'CANCELLED' ? 'order.cancelled' : 'order.status_changed',
          organizationId,
          actorUserId,
          entityType: 'order',
          entityId: order.id,
          changes: { before: { status: order.status }, after: { status: to, ...(reason && { reason }) } },
          ipAddress,
        },
        tx,
      );
    });
    return this.get(tenant, branchId, orderId);
  }

  /** El pedido ya creado con esa clave, si el contenido coincide; 422 si la clave se reutilizó. */
  private async findReplay(organizationId: string, idempotencyKey: string, requestHash: string) {
    const existing = await this.prisma.order.findUnique({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
      include: ORDER_DETAIL,
    });
    if (!existing) {
      return null;
    }
    if (existing.requestHash !== requestHash) {
      throw idempotencyKeyReused('pedido');
    }
    return orderResponse(existing);
  }

  /**
   * Filtro por estado de pago en la base de datos, con la misma regla que paymentStatus():
   * pagado si lo pagado cubre el total (incluye los de total $0); si no, parcial o sin pagar.
   */
  private paymentFilter(payment: 'UNPAID' | 'PARTIAL' | 'PAID'): Prisma.OrderWhereInput {
    const total = this.prisma.order.fields.total;
    switch (payment) {
      case 'PAID':
        return { paidAmount: { gte: total } };
      case 'PARTIAL':
        return { paidAmount: { gt: 0, lt: total } };
      case 'UNPAID':
        return { paidAmount: { equals: 0, lt: total } };
    }
  }

  /**
   * Lo que la cocina necesita de cada línea (qué preparar, cuántas, con qué opciones y notas,
   * sin precios), agrupado por pedido y en el orden en que se pidió.
   */
  private async kitchenItems(organizationId: string, orderIds: string[]) {
    const lines = await this.prisma.orderItem.findMany({
      where: { organizationId, orderId: { in: orderIds } },
      orderBy: [{ orderId: 'asc' }, { position: 'asc' }],
      select: {
        id: true,
        orderId: true,
        productName: true,
        quantity: true,
        notes: true,
        modifiers: { orderBy: { position: 'asc' }, select: { groupName: true, optionName: true } },
      },
    });
    const byOrder = new Map<string, Omit<(typeof lines)[number], 'orderId'>[]>();
    for (const { orderId, ...line } of lines) {
      byOrder.set(orderId, [...(byOrder.get(orderId) ?? []), line]);
    }
    return byOrder;
  }

  /** La sucursal, solo si es del local y el usuario tiene acceso a ella; si no, 404. */
  private async findAccessibleBranch(tenant: Tenant, branchId: string) {
    if (!isUuid(branchId) || (!tenant.allBranches && !tenant.branchIds.includes(branchId))) {
      throw new NotFoundException(BRANCH_NOT_FOUND);
    }
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, organizationId: tenant.organizationId },
      select: { id: true, isActive: true, acceptingOrders: true, organization: { select: { timezone: true } } },
    });
    if (!branch) {
      throw new NotFoundException(BRANCH_NOT_FOUND);
    }
    return branch;
  }

  /** Además de accesible, la sucursal debe estar activa y recibiendo pedidos. */
  private async findOrderingBranch(tenant: Tenant, branchId: string) {
    const branch = await this.findAccessibleBranch(tenant, branchId);
    assertAcceptingOrders(branch);
    return branch;
  }
}

/** Sin pagar, pago parcial o pagado, según los pagos vigentes. */
export function paymentStatus(order: { total: number; paidAmount: number }): 'UNPAID' | 'PARTIAL' | 'PAID' {
  // Primero "pagado": un pedido de total $0 no tiene nada pendiente.
  if (order.paidAmount >= order.total) {
    return 'PAID';
  }
  return order.paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
}

/** Estado en palabras, para los mensajes de error. */
const STATUS_LABEL: Record<OrderStatus, string> = {
  RECEIVED: 'recibido',
  PREPARING: 'en preparación',
  READY: 'listo',
  COMPLETED: 'entregado',
  CANCELLED: 'cancelado',
};

function assertAcceptingOrders(branch: { isActive: boolean; acceptingOrders: boolean }): void {
  if (!branch.isActive || !branch.acceptingOrders) {
    throw conflict('BRANCH_NOT_ACCEPTING_ORDERS', 'La sucursal no está recibiendo pedidos en este momento');
  }
}

/**
 * Siguiente número del día en la sucursal, en una sola sentencia atómica: la fila del contador
 * queda bloqueada hasta el fin de la transacción, así dos pedidos simultáneos nunca comparten
 * número. Si la transacción falla, el número no se consume.
 */
async function nextOrderNumber(
  tx: Prisma.TransactionClient,
  organizationId: string,
  branchId: string,
  date: string,
): Promise<number> {
  const rows = await tx.$queryRaw<{ last_number: number }[]>`
    INSERT INTO order_counters (organization_id, branch_id, business_date, last_number)
    VALUES (${organizationId}::uuid, ${branchId}::uuid, ${date}::date, 1)
    ON CONFLICT (branch_id, business_date)
    DO UPDATE SET last_number = order_counters.last_number + 1
    RETURNING last_number`;
  const [row] = rows;
  if (!row) {
    throw new Error('El contador de pedidos no devolvió un número');
  }
  return row.last_number;
}

function orderResponse(order: OrderWithDetail) {
  return {
    id: order.id,
    branchId: order.branchId,
    number: order.number,
    businessDate: fromDateColumn(order.businessDate),
    type: order.type,
    status: order.status,
    tableLabel: order.tableLabel,
    contactName: order.contactName,
    contactPhone: order.contactPhone,
    notes: order.notes,
    subtotal: order.subtotal,
    total: order.total,
    paidAmount: order.paidAmount,
    /** Lo que falta por pagar. */
    balance: order.total - order.paidAmount,
    paymentStatus: paymentStatus(order),
    createdBy: order.createdBy,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      unitPrice: item.unitPrice,
      optionsPrice: item.optionsPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
      notes: item.notes,
      modifiers: item.modifiers.map((modifier) => ({
        optionId: modifier.optionId,
        groupName: modifier.groupName,
        optionName: modifier.optionName,
        priceDelta: modifier.priceDelta,
      })),
    })),
    /** Pagos, incluidos los anulados (con su motivo). Las propinas no suman al total del pedido. */
    payments: order.payments.map((payment) => ({
      id: payment.id,
      method: payment.method,
      amount: payment.amount,
      tipAmount: payment.tipAmount,
      cashTendered: payment.cashTendered,
      /** Vuelto entregado, si se pagó en efectivo indicando lo recibido. */
      change: payment.cashTendered === null ? null : payment.cashTendered - payment.amount - payment.tipAmount,
      reference: payment.reference,
      cashSessionId: payment.cashSessionId,
      receivedBy: payment.receivedBy,
      createdAt: payment.createdAt,
      voidedAt: payment.voidedAt,
      voidReason: payment.voidReason,
      voidedBy: payment.voidedBy,
    })),
    /** Historial de estados, del más antiguo al más reciente (la primera fila es la creación). */
    history: order.statusChanges.map((change) => ({
      fromStatus: change.fromStatus,
      toStatus: change.toStatus,
      reason: change.reason,
      changedBy: change.changedBy,
      createdAt: change.createdAt,
    })),
  };
}
