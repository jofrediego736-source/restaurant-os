import { computeSessionTotals, type SessionPayment } from './cash-totals.js';

const cash = { id: 'm-cash', name: 'Efectivo', kind: 'CASH' as const };
const card = { id: 'm-card', name: 'Débito', kind: 'CARD' as const };
const payment = (method: SessionPayment['method'], amount: number, tipAmount = 0, voided = false): SessionPayment => ({
  method,
  amount,
  tipAmount,
  voidedAt: voided ? new Date() : null,
});

describe('Cuadratura de un turno', () => {
  it('esperado = fondo + efectivo (con propina) + entradas − salidas; la tarjeta no entra al cajón', () => {
    const totals = computeSessionTotals(
      20000,
      [payment(cash, 10000, 1000), payment(card, 15000, 1500), payment(cash, 5000)],
      [
        { type: 'IN', amount: 3000 },
        { type: 'OUT', amount: 8000 },
      ],
    );
    expect(totals.expectedCash).toBe(20000 + 11000 + 5000 + 3000 - 8000);
    expect(totals).toMatchObject({ salesTotal: 30000, tipsTotal: 2500, paymentsCount: 3, voidedCount: 0, cashIn: 3000, cashOut: 8000 });
    expect(totals.byMethod).toEqual([
      { methodId: 'm-cash', name: 'Efectivo', kind: 'CASH', count: 2, amount: 15000, tips: 1000 },
      { methodId: 'm-card', name: 'Débito', kind: 'CARD', count: 1, amount: 15000, tips: 1500 },
    ]);
  });

  it('los pagos anulados no suman, pero se cuentan', () => {
    const totals = computeSessionTotals(0, [payment(cash, 10000, 0, true), payment(cash, 2000)], []);
    expect(totals).toMatchObject({ expectedCash: 2000, salesTotal: 2000, paymentsCount: 1, voidedCount: 1 });
  });

  it('un turno sin movimientos espera solo el fondo inicial', () => {
    expect(computeSessionTotals(15000, [], []).expectedCash).toBe(15000);
  });
});
