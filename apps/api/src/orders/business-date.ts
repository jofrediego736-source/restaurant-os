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

/** Diferencia (ms) entre la hora local de `timeZone` y UTC en el instante `at`. */
function utcOffsetMs(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Primer instante del día AAAA-MM-DD en `timeZone`, también en días con cambio de hora. */
function startOfDay(date: string, timeZone: string): Date {
  const midnightUtc = toDateColumn(date).getTime();
  const first = new Date(midnightUtc - utcOffsetMs(timeZone, new Date(midnightUtc)));
  const second = new Date(midnightUtc - utcOffsetMs(timeZone, first));
  // Si el offset cambia cerca de medianoche, una de las dos estimaciones cae en el día anterior:
  // vale la más temprana que ya pertenece al día pedido.
  const candidates = [first, second].filter((candidate) => businessDate(timeZone, candidate) === date);
  return candidates.reduce((earliest, candidate) => (candidate < earliest ? candidate : earliest), candidates[0] ?? first);
}

/**
 * Instantes [start, end) del día AAAA-MM-DD en la zona horaria del local. Un día puede durar 23 o
 * 25 horas cuando cambia la hora (en Chile, en abril y septiembre).
 */
export function dayRange(date: string, timeZone: string): { start: Date; end: Date } {
  const next = fromDateColumn(new Date(toDateColumn(date).getTime() + 86_400_000));
  return { start: startOfDay(date, timeZone), end: startOfDay(next, timeZone) };
}
