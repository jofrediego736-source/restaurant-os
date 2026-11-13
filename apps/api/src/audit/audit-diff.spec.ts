import { auditDiff } from './audit-diff.js';

describe('auditDiff', () => {
  it('devuelve solo los campos que cambiaron', () => {
    const before = { name: 'Centro', phone: null, acceptingOrders: true };
    const after = { name: 'Centro', phone: '+56 9 1234 5678', acceptingOrders: false };
    expect(auditDiff(before, after, ['name', 'phone', 'acceptingOrders'])).toEqual({
      before: { phone: null, acceptingOrders: true },
      after: { phone: '+56 9 1234 5678', acceptingOrders: false },
    });
  });

  it('devuelve null si nada cambió (undefined y null cuentan como iguales)', () => {
    expect(auditDiff({ a: 1, b: null }, { a: 1, b: undefined }, ['a', 'b'])).toBeNull();
  });
});
