/**
 * Fecha (AAAA-MM-DD) de un instante en la zona horaria del local. Define a qué "día" pertenece
 * un pedido: la numeración se reinicia cada día y los reportes diarios se agrupan por esta fecha.
 * Ejemplo: 2026-11-14 01:30 UTC es todavía el 13 de noviembre en America/Santiago (UTC-3).
 */
export function businessDate(timeZone: string, at: Date = new Date()): string {
  // en-CA formatea como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** La fecha AAAA-MM-DD como valor para una columna DATE (medianoche UTC, sin hora). */
export function toDateColumn(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

/** Valor de una columna DATE como AAAA-MM-DD. */
export function fromDateColumn(value: Date): string {
  return value.toISOString().slice(0, 10);
}
