import type { PaymentMethodKind } from '../generated/prisma/client.js';

export type SessionPayment = {
  amount: number;
  tipAmount: number;
  voidedAt: Date | null;
  method: { id: string; name: string; kind: PaymentMethodKind };
};

export type SessionMovement = { type: 'IN' | 'OUT'; amount: number };

export type MethodTotal = {
  methodId: string;
  name: string;
  kind: PaymentMethodKind;
  count: number;
  amount: number;
  tips: number;
};

export type SessionTotals = {
  byMethod: MethodTotal[];
  /** Ventas cobradas en el turno (sin propinas ni pagos anulados). */
  salesTotal: number;
  tipsTotal: number;
  paymentsCount: number;
  voidedCount: number;
  cashIn: number;
  cashOut: number;
  /** Efectivo que debería haber en el cajón. */
  expectedCash: number;
};

/**
 * Cuadratura de un turno:
 *   esperado = fondo inicial + pagos en efectivo (monto + propina) + entradas − salidas.
 * Los pagos anulados no suman. El vuelto no cuenta: sale del cajón en el mismo momento.
 * Función pura: la usan la consulta del turno abierto y el cierre.
 */
export function computeSessionTotals(
  openingFloat: number,
  payments: readonly SessionPayment[],
  movements: readonly SessionMovement[],
): SessionTotals {
  const active = payments.filter((payment) => payment.voidedAt === null);
  const byMethod = new Map<string, MethodTotal>();
  for (const payment of active) {
    const total = byMethod.get(payment.method.id) ?? {
      methodId: payment.method.id,
      name: payment.method.name,
      kind: payment.method.kind,
      count: 0,
      amount: 0,
      tips: 0,
    };
    total.count += 1;
    total.amount += payment.amount;
    total.tips += payment.tipAmount;
    byMethod.set(payment.method.id, total);
  }
  const cashSales = active
    .filter((payment) => payment.method.kind === 'CASH')
    .reduce((sum, payment) => sum + payment.amount + payment.tipAmount, 0);
  const cashIn = movements.filter((m) => m.type === 'IN').reduce((sum, m) => sum + m.amount, 0);
  const cashOut = movements.filter((m) => m.type === 'OUT').reduce((sum, m) => sum + m.amount, 0);
  return {
    byMethod: [...byMethod.values()],
    salesTotal: active.reduce((sum, payment) => sum + payment.amount, 0),
    tipsTotal: active.reduce((sum, payment) => sum + payment.tipAmount, 0),
    paymentsCount: active.length,
    voidedCount: payments.length - active.length,
    cashIn,
    cashOut,
    expectedCash: openingFloat + cashSales + cashIn - cashOut,
  };
}
