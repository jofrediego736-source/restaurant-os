import { auditDiff } from './audit-diff.js';

describe('auditDiff', () => {
  it('devuelve solo los campos que cambiaron', () => {
    // Tipo explícito, como el de una sucursal: sin él, TypeScript infiere `phone: null`.
    type BranchFields = { name: string; phone: string | null; acceptingOrders: boolean };
    const before: BranchFields = { name: 'Centro', phone: null, acceptingOrders: true };
    const after = { name: 'Centro', phone: '+56 9 1234 5678', acceptingOrders: false };
    expect(auditDiff(before, after, ['name', 'phone', 'acceptingOrders'])).toEqual({
      before: { phone: null, acceptingOrders: true },
      after: { phone: '+56 9 1234 5678', acceptingOrders: false },
    });
  });

  it('compara arreglos por contenido', () => {
    expect(auditDiff({ p: ['a', 'b'] }, { p: ['a', 'b'] }, ['p'])).toBeNull();
    expect(auditDiff({ p: ['a'] }, { p: ['a', 'b'] }, ['p'])).toEqual({ before: { p: ['a'] }, after: { p: ['a', 'b'] } });
  });

  it('devuelve null si nada cambió (undefined y null cuentan como iguales)', () => {
    expect(auditDiff({ a: 1, b: null }, { a: 1, b: undefined }, ['a', 'b'])).toBeNull();
  });
});
