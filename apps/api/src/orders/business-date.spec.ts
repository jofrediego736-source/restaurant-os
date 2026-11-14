import { businessDate, fromDateColumn, toDateColumn } from './business-date.js';

describe('businessDate', () => {
  it('usa la zona horaria del local, no la del servidor', () => {
    // 01:30 UTC del 14 de noviembre: en Santiago (UTC-3) aún es el 13.
    const at = new Date('2026-11-14T01:30:00Z');
    expect(businessDate('America/Santiago', at)).toBe('2026-11-13');
    expect(businessDate('UTC', at)).toBe('2026-11-14');
  });

  it('convierte de ida y vuelta con una columna DATE', () => {
    expect(fromDateColumn(toDateColumn('2026-11-13'))).toBe('2026-11-13');
  });
});
