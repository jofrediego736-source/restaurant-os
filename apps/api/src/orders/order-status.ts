import type { OrderStatus } from '../generated/prisma/client.js';

/**
 * Transiciones permitidas. Un pedido avanza en orden y se puede cancelar mientras no se haya
 * entregado. COMPLETED y CANCELLED son finales: ya no cambian.
 *
 *   RECEIVED → PREPARING → READY → COMPLETED
 *       └──────────┴─────────┴───→ CANCELLED
 */
const NEXT_STATUS: Record<OrderStatus, OrderStatus | null> = {
  RECEIVED: 'PREPARING',
  PREPARING: 'READY',
  READY: 'COMPLETED',
  COMPLETED: null,
  CANCELLED: null,
};

/** Estados que avanzan con orders.update_status (cancelar es una acción aparte, con motivo). */
export const ADVANCE_STATUSES = ['PREPARING', 'READY', 'COMPLETED'] as const;
export type AdvanceStatus = (typeof ADVANCE_STATUSES)[number];

export function canAdvance(from: OrderStatus, to: AdvanceStatus): boolean {
  return NEXT_STATUS[from] === to;
}

export function canCancel(from: OrderStatus): boolean {
  return from === 'RECEIVED' || from === 'PREPARING' || from === 'READY';
}

export function isFinal(status: OrderStatus): boolean {
  return status === 'COMPLETED' || status === 'CANCELLED';
}
