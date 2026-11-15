import { businessDate, dayRange, fromDateColumn, toDateColumn } from './business-date.js';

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

describe('dayRange', () => {
  it('va de la medianoche del local a la siguiente', () => {
    expect(dayRange('2026-11-15', 'America/Santiago')).toEqual({
      start: new Date('2026-11-15T03:00:00Z'), // UTC-3 (horario de verano)
      end: new Date('2026-11-16T03:00:00Z'),
    });
    expect(dayRange('2026-07-01', 'America/Santiago').start).toEqual(new Date('2026-07-01T04:00:00Z')); // UTC-4
    expect(dayRange('2026-11-15', 'UTC').start).toEqual(new Date('2026-11-15T00:00:00Z'));
  });

  it('en días con cambio de hora, empieza en el primer instante del día y termina donde empieza el siguiente', () => {
    // Revisa días de todo el año (incluidos los cambios de hora de Chile) sin depender de sus fechas exactas.
    for (let day = 0; day < 366; day += 1) {
      const date = fromDateColumn(new Date(Date.UTC(2026, 0, 1) + day * 86_400_000));
      const { start, end } = dayRange(date, 'America/Santiago');
      expect(businessDate('America/Santiago', start)).toBe(date);
      expect(businessDate('America/Santiago', new Date(start.getTime() - 1))).not.toBe(date);
      expect(businessDate('America/Santiago', new Date(end.getTime() - 1))).toBe(date);
      expect([23, 24, 25]).toContain((end.getTime() - start.getTime()) / 3_600_000);
    }
  });
});
