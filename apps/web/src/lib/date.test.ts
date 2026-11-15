import { describe, expect, it } from "vitest";
import { describeDifference } from "./date";

describe("describeDifference", () => {
  const format = (amount: number) => `$${amount}`;
  it("describe la cuadratura en palabras", () => {
    expect(describeDifference(0, format)).toBe("Cuadra");
    expect(describeDifference(-500, format)).toBe("Faltan $500");
    expect(describeDifference(200, format)).toBe("Sobran $200");
  });
});
