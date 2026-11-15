import { describe, expect, it } from "vitest";
import type { CashSessionSummary, PaymentMethod } from "./api/types";
import { changeDue, paymentProblem, suggestedSession, type PaymentInput } from "./payment";

const cash: PaymentMethod = { id: "c", name: "Efectivo", kind: "CASH", requiresReference: false, isActive: true, sortOrder: 0 };
const pos: PaymentMethod = { id: "p", name: "POS Getnet", kind: "CARD", requiresReference: true, isActive: true, sortOrder: 1 };
const base: PaymentInput = { method: cash, amount: 4000, tip: 0, tendered: null, reference: "", sessionId: "s1", balance: 10000 };

describe("cobro", () => {
  it("calcula el vuelto con la propina incluida", () => {
    expect(changeDue(5000, 4000, 500)).toBe(500);
  });

  it("valida monto, propina, turno, efectivo recibido y número de operación", () => {
    expect(paymentProblem(base)).toBeNull();
    expect(paymentProblem({ ...base, method: undefined })).toContain("medio de pago");
    expect(paymentProblem({ ...base, amount: 12000 })).toContain("supera");
    expect(paymentProblem({ ...base, tip: null })).toContain("propina");
    expect(paymentProblem({ ...base, sessionId: null })).toContain("turno");
    expect(paymentProblem({ ...base, tendered: 3000 })).toContain("no alcanza");
    expect(paymentProblem({ ...base, method: pos, sessionId: null })).toContain("número de operación");
    expect(paymentProblem({ ...base, method: pos, sessionId: null, reference: "OP-1" })).toBeNull();
  });

  it("sugiere el turno propio o el único abierto", () => {
    const session = (id: string, userId: string): CashSessionSummary => ({
      id,
      register: { id: `r-${id}`, name: id },
      status: "OPEN",
      openedBy: { id: userId, name: userId },
      openedAt: "2026-11-15T12:00:00Z",
    });
    expect(suggestedSession([session("a", "otra"), session("b", "yo")], "yo")).toBe("b");
    expect(suggestedSession([session("a", "otra")], "yo")).toBe("a");
    expect(suggestedSession([session("a", "otra"), session("b", "otra2")], "yo")).toBeNull();
    expect(suggestedSession([], "yo")).toBeNull();
  });
});
