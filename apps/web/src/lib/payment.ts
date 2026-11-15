import type { CashSessionSummary, PaymentMethod } from "./api/types";

export type PaymentInput = {
  method: PaymentMethod | undefined;
  amount: number | null;
  tip: number | null;
  /** Efectivo recibido; null si no se indicó. */
  tendered: number | null;
  reference: string;
  sessionId: string | null;
  balance: number;
};

/** Vuelto a entregar en efectivo (lo recibido menos el monto y la propina). */
export function changeDue(tendered: number, amount: number, tip: number): number {
  return tendered - amount - tip;
}

/** Primer problema del pago, para mostrarlo antes de enviarlo; null si está listo. */
export function paymentProblem(input: PaymentInput): string | null {
  const { method, amount, tip, tendered, reference, sessionId, balance } = input;
  if (!method) {
    return "Elige un medio de pago.";
  }
  if (amount === null || amount < 1) {
    return "Escribe el monto a cobrar.";
  }
  if (amount > balance) {
    return "El monto supera lo que falta por pagar.";
  }
  if (tip === null) {
    return "La propina debe ser un monto en pesos (o 0).";
  }
  if (method.requiresReference && reference.trim() === "") {
    return `"${method.name}" exige el número de operación del comprobante.`;
  }
  if (method.kind === "CASH") {
    if (!sessionId) {
      return "El efectivo debe registrarse en un turno de caja abierto.";
    }
    if (tendered !== null && tendered < amount + tip) {
      return "El efectivo recibido no alcanza para el monto y la propina.";
    }
  }
  return null;
}

/**
 * Turno sugerido para el efectivo: el que abrió la misma persona; si no tiene, el único abierto.
 * Con varios abiertos ajenos, null: la persona elige.
 */
export function suggestedSession(sessions: readonly CashSessionSummary[], userId: string): string | null {
  const own = sessions.find((session) => session.openedBy?.id === userId);
  if (own) {
    return own.id;
  }
  return sessions.length === 1 ? sessions[0].id : null;
}
