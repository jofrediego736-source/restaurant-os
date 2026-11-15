import { describe, expect, it } from "vitest";
import { formatMoney, slugify } from "./format";

describe("formatMoney", () => {
  it("formatea pesos chilenos sin decimales", () => {
    // Intl puede usar un espacio no separable: se normaliza para comparar.
    expect(formatMoney(4990).replace(/\s/g, "")).toBe("$4.990");
    expect(formatMoney(1250000).replace(/\s/g, "")).toBe("$1.250.000");
  });
});

describe("slugify", () => {
  it("genera un identificador válido para la API", () => {
    expect(slugify("Sushi Tokio")).toBe("sushi-tokio");
    expect(slugify("  Café Ñuñoa & Co.  ")).toBe("cafe-nunoa-co");
    expect(slugify("---")).toBe("");
  });
});
