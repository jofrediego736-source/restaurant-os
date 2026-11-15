import { describe, expect, it } from "vitest";
import { addDays, barWidth, periodProblem, presetPeriods, toCsv } from "./reports";

describe("períodos", () => {
  it("calcula los períodos rápidos, también a inicio de año", () => {
    const periods = Object.fromEntries(presetPeriods("2026-01-03").map((preset) => [preset.key, preset.period]));
    expect(periods.yesterday).toEqual({ from: "2026-01-02", to: "2026-01-02" });
    expect(periods["7days"]).toEqual({ from: "2025-12-28", to: "2026-01-03" });
    expect(periods.month).toEqual({ from: "2026-01-01", to: "2026-01-03" });
    expect(periods.lastMonth).toEqual({ from: "2025-12-01", to: "2025-12-31" });
  });

  it("mes anterior de marzo termina el 28 de febrero", () => {
    const lastMonth = presetPeriods("2026-03-15").find((preset) => preset.key === "lastMonth");
    expect(lastMonth?.period).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("valida como la API", () => {
    expect(periodProblem({ from: "2026-01-01", to: "2026-04-02" })).toBeNull(); // 92 días
    expect(periodProblem({ from: "2026-01-01", to: "2026-04-03" })).toContain("92");
    expect(periodProblem({ from: "2026-02-02", to: "2026-02-01" })).toContain("posterior");
  });
});

describe("toCsv", () => {
  it("usa ; y BOM, y escapa comillas y separadores", () => {
    const csv = toCsv(["Producto", "Monto"], [["Roll \"especial\"; grande", 9500]]);
    expect(csv.startsWith("﻿Producto;Monto\r\n")).toBe(true);
    expect(csv).toContain('"Roll ""especial""; grande";9500');
  });
});

describe("barWidth", () => {
  it("es proporcional al máximo", () => {
    expect(barWidth(50, 200)).toBe(25);
    expect(barWidth(5, 0)).toBe(0);
  });
});
