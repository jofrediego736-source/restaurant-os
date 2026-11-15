import { describe, expect, it } from "vitest";
import { addLine, itemCount, removeLine, setNotes, setQuantity, toOrderItems, type CartLine } from "./cart";

const pizza = { productId: "p1", name: "Pizza", optionIds: ["grande", "queso"], optionNames: ["Grande", "Queso"] };

describe("pedido en curso", () => {
  it("suma una unidad si el producto y sus opciones son iguales; si no, crea otra línea", () => {
    let lines: CartLine[] = addLine([], pizza, "a");
    lines = addLine(lines, { ...pizza, optionIds: ["queso", "grande"] }, "b"); // Mismo pedido, otro orden.
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(2);
    lines = addLine(lines, { ...pizza, optionIds: ["mediana"], optionNames: ["Mediana"] }, "c");
    expect(lines).toHaveLength(2);
    expect(itemCount(lines)).toBe(3);
  });

  it("una línea con nota no se mezcla con otra igual sin nota", () => {
    let lines: CartLine[] = addLine([], pizza, "a");
    lines = setNotes(lines, "a", "Bien cocida");
    lines = addLine(lines, pizza, "b");
    expect(lines.map((line) => line.quantity)).toEqual([1, 1]);
  });

  it("la cantidad queda entre 1 y 99; quitar elimina la línea", () => {
    let lines: CartLine[] = addLine([], pizza, "a");
    expect(setQuantity(lines, "a", 0)[0].quantity).toBe(1);
    expect(setQuantity(lines, "a", 150)[0].quantity).toBe(99);
    lines = removeLine(lines, "a");
    expect(lines).toEqual([]);
  });

  it("envía a la API solo producto, cantidad, opciones y nota (sin precios)", () => {
    let lines: CartLine[] = addLine([], pizza, "a");
    lines = addLine(lines, { productId: "p2", name: "Bebida", optionIds: [], optionNames: [] }, "b");
    lines = setNotes(lines, "a", "  sin aceitunas ");
    expect(toOrderItems(lines)).toEqual([
      { productId: "p1", quantity: 1, optionIds: ["grande", "queso"], notes: "sin aceitunas" },
      { productId: "p2", quantity: 1, optionIds: [] },
    ]);
  });
});
