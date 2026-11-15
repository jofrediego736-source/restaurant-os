import { describe, expect, it } from "vitest";
import { moveId, parseAmount, selectionRule } from "./catalog-rules";

describe("selectionRule", () => {
  it("describe la regla del grupo en palabras", () => {
    expect(selectionRule(1, 1)).toBe("Elige 1 (obligatorio)");
    expect(selectionRule(0, 1)).toBe("Elige 1 (opcional)");
    expect(selectionRule(0, 3)).toBe("Hasta 3 (opcional)");
    expect(selectionRule(1, 3)).toBe("Entre 1 y 3");
  });
});

describe("parseAmount", () => {
  it("acepta pesos con o sin puntos y signo", () => {
    expect(parseAmount("4990")).toBe(4990);
    expect(parseAmount("$4.990")).toBe(4990);
    expect(parseAmount("0")).toBe(0);
  });

  it("rechaza decimales, negativos y texto", () => {
    expect(parseAmount("4990,5")).toBeNull();
    expect(parseAmount("-100")).toBeNull();
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });
});

describe("moveId", () => {
  it("intercambia con el vecino y no se sale de los extremos", () => {
    expect(moveId(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveId(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveId(["a", "b"], "a", -1)).toEqual(["a", "b"]);
  });
});
