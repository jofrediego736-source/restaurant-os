import { canAdvance, canCancel, isFinal } from './order-status.js';

describe('Estados del pedido', () => {
  it('avanza solo al estado siguiente', () => {
    expect(canAdvance('RECEIVED', 'PREPARING')).toBe(true);
    expect(canAdvance('PREPARING', 'READY')).toBe(true);
    expect(canAdvance('READY', 'COMPLETED')).toBe(true);
    expect(canAdvance('RECEIVED', 'READY')).toBe(false); // No se salta pasos.
    expect(canAdvance('READY', 'PREPARING')).toBe(false); // No retrocede.
    expect(canAdvance('PREPARING', 'PREPARING')).toBe(false);
  });

  it('se cancela mientras no se haya entregado; los estados finales no cambian', () => {
    expect(canCancel('RECEIVED')).toBe(true);
    expect(canCancel('PREPARING')).toBe(true);
    expect(canCancel('READY')).toBe(true);
    expect(canCancel('COMPLETED')).toBe(false);
    expect(canCancel('CANCELLED')).toBe(false);
    expect(canAdvance('COMPLETED', 'COMPLETED')).toBe(false);
    expect(canAdvance('CANCELLED', 'PREPARING')).toBe(false);
    expect(isFinal('COMPLETED') && isFinal('CANCELLED') && !isFinal('READY')).toBe(true);
  });
});
