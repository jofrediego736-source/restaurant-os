import type { OrderStatus } from "./api/types";

/** Minutos de espera para pasar a amarillo y a rojo. Cada pantalla puede ajustarlos. */
export type UrgencyThresholds = { warning: number; late: number };
export const DEFAULT_THRESHOLDS: UrgencyThresholds = { warning: 10, late: 20 };

export type Urgency = "normal" | "warning" | "late";

export function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
}

export function urgency(minutes: number, thresholds: UrgencyThresholds): Urgency {
  if (minutes >= thresholds.late) {
    return "late";
  }
  return minutes >= thresholds.warning ? "warning" : "normal";
}

/** "3 min", "1 h 05 min". */
export function formatWait(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** Lee los umbrales guardados; si no son válidos (o no hay), los de fábrica. */
export function parseThresholds(raw: string | null): UrgencyThresholds {
  try {
    const value = JSON.parse(raw ?? "") as Partial<UrgencyThresholds>;
    const warning = Number(value.warning);
    const late = Number(value.late);
    if (Number.isInteger(warning) && Number.isInteger(late) && warning >= 1 && late > warning && late <= 240) {
      return { warning, late };
    }
  } catch {
    // Valor dañado o ausente.
  }
  return DEFAULT_THRESHOLDS;
}

/** Pedidos que no estaban en la consulta anterior (para avisar con sonido). La primera carga no avisa. */
export function newOrderIds(previous: ReadonlySet<string> | null, current: readonly { id: string; status: OrderStatus }[]): string[] {
  if (previous === null) {
    return [];
  }
  return current.filter((order) => order.status === "RECEIVED" && !previous.has(order.id)).map((order) => order.id);
}

/** Columnas de la cocina, en orden, con el más antiguo primero (el que lleva más esperando). */
export const KITCHEN_COLUMNS: { status: OrderStatus; label: string }[] = [
  { status: "RECEIVED", label: "Recibidos" },
  { status: "PREPARING", label: "En preparación" },
  { status: "READY", label: "Listos" },
];

export function byStatusOldestFirst<T extends { status: OrderStatus; createdAt: string }>(orders: readonly T[], status: OrderStatus): T[] {
  return orders.filter((order) => order.status === status).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
