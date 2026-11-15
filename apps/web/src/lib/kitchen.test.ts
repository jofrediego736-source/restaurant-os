import { describe, expect, it } from "vitest";
import { byStatusOldestFirst, DEFAULT_THRESHOLDS, formatWait, minutesSince, newOrderIds, parseThresholds, urgency } from "./kitchen";

describe("espera y urgencia", () => {
  it("calcula minutos y color por umbral", () => {
    const now = new Date("2026-11-15T12:30:00Z").getTime();
    expect(minutesSince("2026-11-15T12:18:30Z", now)).toBe(11);
    expect(urgency(9, DEFAULT_THRESHOLDS)).toBe("normal");
    expect(urgency(10, DEFAULT_THRESHOLDS)).toBe("warning");
    expect(urgency(20, DEFAULT_THRESHOLDS)).toBe("late");
    expect(formatWait(7)).toBe("7 min");
    expect(formatWait(65)).toBe("1 h 05 min");
  });
});

describe("parseThresholds", () => {
  it("acepta valores coherentes y si no, usa los de fábrica", () => {
    expect(parseThresholds('{"warning":5,"late":15}')).toEqual({ warning: 5, late: 15 });
    expect(parseThresholds('{"warning":15,"late":5}')).toEqual(DEFAULT_THRESHOLDS);
    expect(parseThresholds("dañado")).toEqual(DEFAULT_THRESHOLDS);
    expect(parseThresholds(null)).toEqual(DEFAULT_THRESHOLDS);
  });
});

describe("newOrderIds", () => {
  it("avisa solo de los recibidos nuevos, y nunca en la primera carga", () => {
    const current = [
      { id: "a", status: "RECEIVED" as const },
      { id: "b", status: "RECEIVED" as const },
      { id: "c", status: "PREPARING" as const },
    ];
    expect(newOrderIds(null, current)).toEqual([]);
    expect(newOrderIds(new Set(["a"]), current)).toEqual(["b"]);
  });
});

describe("byStatusOldestFirst", () => {
  it("filtra por estado y pone primero el más antiguo", () => {
    const orders = [
      { id: "2", status: "RECEIVED" as const, createdAt: "2026-11-15T12:10:00Z" },
      { id: "1", status: "RECEIVED" as const, createdAt: "2026-11-15T12:00:00Z" },
      { id: "3", status: "READY" as const, createdAt: "2026-11-15T11:00:00Z" },
    ];
    expect(byStatusOldestFirst(orders, "RECEIVED").map((order) => order.id)).toEqual(["1", "2"]);
  });
});
