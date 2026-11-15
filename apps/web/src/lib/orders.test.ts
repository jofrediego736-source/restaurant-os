import { describe, expect, it } from "vitest";
import { canBeCancelled, nextStep, ordersQuery, todayIso } from "./orders";

describe("ordersQuery", () => {
  it("los activos se piden como tres estados separados por coma", () => {
    const query = new URLSearchParams(ordersQuery({ status: "active", payment: "all", date: "" }));
    expect(query.get("status")).toBe("RECEIVED,PREPARING,READY");
    expect(query.has("payment")).toBe(false);
    expect(query.has("date")).toBe(false);
    expect(query.get("limit")).toBe("50");
  });

  it("combina estado, pago, día y página", () => {
    const query = new URLSearchParams(ordersQuery({ status: "READY", payment: "UNPAID", date: "2026-11-15" }, "abc"));
    expect(query.get("status")).toBe("READY");
    expect(query.get("payment")).toBe("UNPAID");
    expect(query.get("date")).toBe("2026-11-15");
    expect(query.get("before")).toBe("abc");
  });

  it("todos los estados no filtra por estado", () => {
    expect(new URLSearchParams(ordersQuery({ status: "all", payment: "PAID", date: "" })).has("status")).toBe(false);
  });
});

describe("transiciones", () => {
  it("avanza en orden y los estados finales no avanzan ni se cancelan", () => {
    expect(nextStep("RECEIVED")?.status).toBe("PREPARING");
    expect(nextStep("READY")?.status).toBe("COMPLETED");
    expect(nextStep("COMPLETED")).toBeNull();
    expect(canBeCancelled("READY")).toBe(true);
    expect(canBeCancelled("COMPLETED")).toBe(false);
    expect(canBeCancelled("CANCELLED")).toBe(false);
  });
});

describe("todayIso", () => {
  it("formatea AAAA-MM-DD", () => {
    expect(todayIso(new Date(2026, 10, 5, 12))).toBe("2026-11-05");
  });
});
