import { buildDefaultPaymentMethods, DEFAULT_PAYMENT_METHODS } from '../access-control/role-templates.js';
import { paymentStatus } from '../orders/orders.service.js';
import { recordPaymentSchema } from './payments.schemas.js';

describe('Estado de pago de un pedido', () => {
  it('sin pagar, parcial o pagado según los pagos vigentes', () => {
    expect(paymentStatus({ total: 10000, paidAmount: 0 })).toBe('UNPAID');
    expect(paymentStatus({ total: 10000, paidAmount: 4000 })).toBe('PARTIAL');
    expect(paymentStatus({ total: 10000, paidAmount: 10000 })).toBe('PAID');
    // Un pedido de total $0 no tiene nada pendiente.
    expect(paymentStatus({ total: 0, paidAmount: 0 })).toBe('PAID');
  });
});

describe('Medios de pago iniciales', () => {
  it('tienen nombres únicos y quedan en orden para el local', () => {
    const names = DEFAULT_PAYMENT_METHODS.map((method) => method.name);
    expect(new Set(names).size).toBe(names.length);
    const methods = buildDefaultPaymentMethods('org-1');
    expect(methods.every((method) => method.organizationId === 'org-1')).toBe(true);
    expect(methods.map((method) => method.sortOrder)).toEqual([0, 1, 2, 3]);
    expect(methods.filter((method) => method.kind === 'CASH')).toHaveLength(1);
  });
});

describe('Registro de un pago', () => {
  const METHOD = '01a1d4fb-cf48-729b-9e46-05af1b71bb8a';

  it('monto entero y positivo; la propina parte en 0', () => {
    expect(recordPaymentSchema.parse({ paymentMethodId: METHOD, amount: 4990 })).toMatchObject({ tipAmount: 0 });
    expect(recordPaymentSchema.safeParse({ paymentMethodId: METHOD, amount: 0 }).success).toBe(false);
    expect(recordPaymentSchema.safeParse({ paymentMethodId: METHOD, amount: 10.5 }).success).toBe(false);
    expect(recordPaymentSchema.safeParse({ paymentMethodId: METHOD, amount: 1000, tipAmount: -1 }).success).toBe(false);
  });
});
