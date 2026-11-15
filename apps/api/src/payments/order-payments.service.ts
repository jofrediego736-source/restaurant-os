import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tenant } from '../access-control/tenant.js';
import { AuditService } from '../audit/audit.service.js';
import { badRequest, conflict, isUniqueViolation } from '../common/errors.js';
import { assertIdempotencyKey, idempotencyKeyReused, requestHash as hashRequest } from '../common/idempotency.js';
import { isUuid } from '../common/uuid.js';
import { OrdersService } from '../orders/orders.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RecordPaymentInput, VoidPaymentInput } from './payments.schemas.js';

const ORDER_NOT_FOUND = 'Pedido no encontrado';
const PAYMENT_NOT_FOUND = 'Pago no encontrado';

/**
 * Pagos de un pedido: se registra lo que se cobró en efectivo o en el POS del local.
 * Las respuestas devuelven el pedido actualizado (pagado, pendiente y lista de pagos).
 */
@Injectable()
export class OrderPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly audit: AuditService,
  ) {}

  async list(tenant: Tenant, branchId: string, orderId: string) {
    return (await this.orders.get(tenant, branchId, orderId)).payments;
  }

  /**
   * Registra un pago. Exige Idempotency-Key: un doble clic o un reintento no cobra dos veces.
   * La suma de los pagos vigentes nunca supera el total del pedido, aunque lleguen a la vez.
   */
  async record(
    tenant: Tenant,
    branchId: string,
    orderId: string,
    input: RecordPaymentInput,
    idempotencyKey: string | undefined,
    actorUserId: string,
    ipAddress?: string,
  ) {
    assertIdempotencyKey(idempotencyKey);
    assertAccess(tenant, branchId, orderId);
    const organizationId = tenant.organizationId;
    const requestHash = hashRequest({ orderId, input });

    if (await this.isReplay(organizationId, idempotencyKey, requestHash)) {
      return this.orders.get(tenant, branchId, orderId);
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const order = await tx.order.findFirst({
          where: { id: orderId, organizationId, branchId },
          select: { id: true, number: true, status: true, total: true, paidAmount: true },
        });
        if (!order) {
          throw new NotFoundException(ORDER_NOT_FOUND);
        }
        if (order.status === 'CANCELLED') {
          throw conflict('ORDER_CANCELLED', `El pedido #${order.number} está cancelado: no recibe pagos`);
        }

        const method = await tx.paymentMethod.findFirst({ where: { id: input.paymentMethodId, organizationId } });
        if (!method) {
          throw badRequest('INVALID_PAYMENT_METHOD', 'El medio de pago no existe en este local');
        }
        if (!method.isActive) {
          throw badRequest('PAYMENT_METHOD_INACTIVE', `"${method.name}" está archivado: elige otro medio de pago`);
        }
        const reference = input.reference ? input.reference : null;
        if (method.requiresReference && !reference) {
          throw badRequest('REFERENCE_REQUIRED', `"${method.name}" exige el número de operación del comprobante`);
        }
        if (input.cashTendered !== undefined) {
          if (method.kind !== 'CASH') {
            throw badRequest('CASH_TENDERED_NOT_CASH', 'El efectivo recibido solo se indica en pagos en efectivo');
          }
          if (input.cashTendered < input.amount + input.tipAmount) {
            throw badRequest('INSUFFICIENT_CASH', 'El efectivo recibido no alcanza para el monto y la propina');
          }
        }

        // El efectivo entra a un cajón: exige un turno abierto de la misma sucursal. Los demás
        // medios pueden asociarse a un turno (aparecen en su resumen) o no.
        if (method.kind === 'CASH' && !input.cashSessionId) {
          throw badRequest('CASH_SESSION_REQUIRED', 'Los pagos en efectivo deben registrarse en un turno de caja abierto');
        }
        if (input.cashSessionId) {
          // Bloquea la fila del turno: un cierre simultáneo espera a que este pago termine.
          const [session] = await tx.$queryRaw<{ status: string }[]>`
            SELECT status FROM cash_sessions
            WHERE id = ${input.cashSessionId}::uuid
              AND organization_id = ${organizationId}::uuid
              AND branch_id = ${branchId}::uuid
            FOR UPDATE`;
          if (!session) {
            throw badRequest('INVALID_CASH_SESSION', 'El turno de caja no existe en esta sucursal');
          }
          if (session.status !== 'OPEN') {
            throw conflict('CASH_SESSION_CLOSED', 'El turno de caja ya está cerrado: elige un turno abierto');
          }
        }

        // Una sola sentencia condicional: suma el pago solo si no excede el total y el pedido
        // no se canceló. Dos cobros simultáneos quedan en fila sobre la misma fila del pedido.
        const updated = await tx.$executeRaw`
          UPDATE orders
          SET paid_amount = paid_amount + ${input.amount}::integer, updated_at = now()
          WHERE id = ${order.id}::uuid
            AND status <> 'CANCELLED'
            AND paid_amount + ${input.amount}::integer <= total`;
        if (updated === 0) {
          const current = await tx.order.findUniqueOrThrow({
            where: { id: order.id },
            select: { status: true, total: true, paidAmount: true },
          });
          if (current.status === 'CANCELLED') {
            throw conflict('ORDER_CANCELLED', `El pedido #${order.number} está cancelado: no recibe pagos`);
          }
          throw conflict(
            'AMOUNT_EXCEEDS_BALANCE',
            `El monto supera lo que falta por pagar del pedido #${order.number} ($${current.total - current.paidAmount})`,
          );
        }

        const payment = await tx.orderPayment.create({
          data: {
            organizationId,
            orderId: order.id,
            paymentMethodId: method.id,
            amount: input.amount,
            tipAmount: input.tipAmount,
            cashTendered: input.cashTendered ?? null,
            reference,
            cashSessionId: input.cashSessionId ?? null,
            idempotencyKey,
            requestHash,
            receivedByUserId: actorUserId,
          },
        });
        await this.audit.record(
          {
            action: 'payment.recorded',
            organizationId,
            actorUserId,
            entityType: 'order',
            entityId: order.id,
            changes: {
              after: { paymentId: payment.id, method: method.name, amount: input.amount, tipAmount: input.tipAmount },
            },
            ipAddress,
          },
          tx,
        );
      });
    } catch (error) {
      // Dos envíos simultáneos con la misma clave: el segundo devuelve el resultado del primero.
      if (isUniqueViolation(error) && (await this.isReplay(organizationId, idempotencyKey, requestHash))) {
        return this.orders.get(tenant, branchId, orderId);
      }
      throw error;
    }
    return this.orders.get(tenant, branchId, orderId);
  }

  /**
   * Anula un pago mal registrado, con motivo. La devolución del dinero se hace en el POS. Un pago
   * en efectivo de un turno ya cerrado no se anula: la devolución va como salida de efectivo.
   */
  async void(
    tenant: Tenant,
    branchId: string,
    orderId: string,
    paymentId: string,
    input: VoidPaymentInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    assertAccess(tenant, branchId, orderId);
    if (!isUuid(paymentId)) {
      throw new NotFoundException(PAYMENT_NOT_FOUND);
    }
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const payment = await tx.orderPayment.findFirst({
        where: { id: paymentId, organizationId, orderId, order: { branchId } },
        select: { id: true, amount: true, tipAmount: true, voidedAt: true, cashSessionId: true, method: { select: { kind: true } } },
      });
      if (!payment) {
        throw new NotFoundException(PAYMENT_NOT_FOUND);
      }
      if (payment.cashSessionId) {
        // Bloquea el turno: una anulación y un cierre simultáneos no se pisan.
        const [session] = await tx.$queryRaw<{ status: string }[]>`
          SELECT status FROM cash_sessions WHERE id = ${payment.cashSessionId}::uuid FOR UPDATE`;
        // El efectivo de un turno ya cuadrado no se toca: la devolución sale del cajón actual.
        if (session?.status === 'CLOSED' && payment.method.kind === 'CASH' && payment.voidedAt === null) {
          throw conflict(
            'CASH_SESSION_CLOSED',
            'Este pago en efectivo pertenece a un turno ya cerrado: registra la devolución como movimiento de salida en un turno abierto',
          );
        }
      }
      // Condicional: si dos personas anulan a la vez, solo una descuenta el monto.
      const { count } = await tx.orderPayment.updateMany({
        where: { id: payment.id, voidedAt: null },
        data: { voidedAt: new Date(), voidReason: input.reason, voidedByUserId: actorUserId },
      });
      if (count === 0) {
        throw conflict('PAYMENT_ALREADY_VOIDED', 'Este pago ya estaba anulado');
      }
      await tx.$executeRaw`
        UPDATE orders
        SET paid_amount = paid_amount - ${payment.amount}::integer, updated_at = now()
        WHERE id = ${orderId}::uuid`;
      await this.audit.record(
        {
          action: 'payment.voided',
          organizationId,
          actorUserId,
          entityType: 'order',
          entityId: orderId,
          changes: {
            before: { paymentId: payment.id, amount: payment.amount, tipAmount: payment.tipAmount },
            after: { voided: true, reason: input.reason },
          },
          ipAddress,
        },
        tx,
      );
    });
    return this.orders.get(tenant, branchId, orderId);
  }

  /** true si la clave ya registró este mismo pago; 422 si se usó para otro distinto. */
  private async isReplay(organizationId: string, idempotencyKey: string, requestHash: string): Promise<boolean> {
    const existing = await this.prisma.orderPayment.findUnique({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
      select: { requestHash: true },
    });
    if (!existing) {
      return false;
    }
    if (existing.requestHash !== requestHash) {
      throw idempotencyKeyReused('pago');
    }
    return true;
  }
}

/** Acceso a la sucursal (las sucursales asignadas) e IDs con formato válido; si no, 404. */
function assertAccess(tenant: Tenant, branchId: string, orderId: string): void {
  if (!isUuid(branchId) || (!tenant.allBranches && !tenant.branchIds.includes(branchId))) {
    throw new NotFoundException('Sucursal no encontrada');
  }
  if (!isUuid(orderId)) {
    throw new NotFoundException(ORDER_NOT_FOUND);
  }
}
