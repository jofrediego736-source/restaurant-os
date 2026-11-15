import type { OrderPaymentStatus, OrderStatus, OrderType } from "./api/types";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  RECEIVED: "Recibido",
  PREPARING: "En preparación",
  READY: "Listo",
  COMPLETED: "Entregado",
  CANCELLED: "Cancelado",
};

export const PAYMENT_LABEL: Record<OrderPaymentStatus, string> = {
  UNPAID: "Sin pagar",
  PARTIAL: "Pago parcial",
  PAID: "Pagado",
};

export const TYPE_LABEL: Record<OrderType, string> = { DINE_IN: "En el local", TAKEAWAY: "Para llevar" };

/** Mismas transiciones que la API: avanza en orden; entregado y cancelado son finales. */
const NEXT: Record<OrderStatus, { status: OrderStatus; action: string } | null> = {
  RECEIVED: { status: "PREPARING", action: "Empezar a preparar" },
  PREPARING: { status: "READY", action: "Marcar como listo" },
  READY: { status: "COMPLETED", action: "Marcar como entregado" },
  COMPLETED: null,
  CANCELLED: null,
};

export function nextStep(status: OrderStatus) {
  return NEXT[status];
}

export function canBeCancelled(status: OrderStatus): boolean {
  return status === "RECEIVED" || status === "PREPARING" || status === "READY";
}

export const ACTIVE_STATUSES: readonly OrderStatus[] = ["RECEIVED", "PREPARING", "READY"];

/** "active" = recibidos, en preparación y listos; "all" = sin filtro. */
export type StatusFilter = "active" | "all" | OrderStatus;

export type OrderFilters = { status: StatusFilter; payment: OrderPaymentStatus | "all"; date: string };

/** Consulta para GET /orders. `date` vacío = cualquier día. */
export function ordersQuery(filters: OrderFilters, before?: string): string {
  const params = new URLSearchParams({ limit: "50" });
  if (filters.status === "active") {
    params.set("status", ACTIVE_STATUSES.join(","));
  } else if (filters.status !== "all") {
    params.set("status", filters.status);
  }
  if (filters.payment !== "all") {
    params.set("payment", filters.payment);
  }
  if (filters.date) {
    params.set("date", filters.date);
  }
  if (before) {
    params.set("before", before);
  }
  return params.toString();
}

/** Fecha AAAA-MM-DD de hoy en la zona horaria del navegador (la del local, si se usa en el local). */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
