const DAY_MS = 86_400_000;

/** Fecha AAAA-MM-DD desplazada en días (aritmética en UTC: sin problemas de cambio de hora). */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export type Period = { from: string; to: string };

/** Períodos rápidos a partir de "hoy" (fecha local del local). */
export function presetPeriods(today: string): { key: string; label: string; period: Period }[] {
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  const previousMonthLast = addDays(firstOfMonth, -1);
  const previousMonthFirst = `${previousMonthLast.slice(0, 7)}-01`;
  return [
    { key: "today", label: "Hoy", period: { from: today, to: today } },
    { key: "yesterday", label: "Ayer", period: { from: addDays(today, -1), to: addDays(today, -1) } },
    { key: "7days", label: "Últimos 7 días", period: { from: addDays(today, -6), to: today } },
    { key: "month", label: "Este mes", period: { from: firstOfMonth, to: today } },
    { key: "lastMonth", label: "Mes anterior", period: { from: previousMonthFirst, to: previousMonthLast } },
  ];
}

/** Mismo límite que la API: hasta 92 días, y "desde" no posterior a "hasta". */
export function periodProblem(period: Period): string | null {
  if (!period.from || !period.to) {
    return "Elige las dos fechas.";
  }
  if (period.from > period.to) {
    return "La fecha desde no puede ser posterior a la fecha hasta.";
  }
  if ((Date.parse(period.to) - Date.parse(period.from)) / DAY_MS >= 92) {
    return "El período no puede superar 92 días.";
  }
  return null;
}

/**
 * CSV para Excel en español (Chile): separador ";" (la coma es el separador decimal) y BOM para
 * que reconozca los acentos. Los montos van como números enteros, sin puntos de miles.
 */
export function toCsv(headers: readonly string[], rows: readonly (readonly (string | number)[])[]): string {
  const cell = (value: string | number) => {
    const text = String(value);
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `﻿${[headers, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}

/** Ancho relativo de una barra (0 a 100). */
export function barWidth(value: number, max: number): number {
  return max > 0 ? Math.round((value / max) * 100) : 0;
}

/** "lun 03" a partir de AAAA-MM-DD (para el eje del gráfico por día). */
export function shortDay(date: string): string {
  const label = new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "2-digit", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  return label.replace(".", "");
}
