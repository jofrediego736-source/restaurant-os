/**
 * Pedido en curso en el punto de venta. Solo guarda qué se eligió: los precios y el total los
 * calcula siempre la API (/orders/quote), para no duplicar su lógica en la pantalla.
 */

export type CartLine = {
  /** Identificador local de la línea (no se envía a la API). */
  key: string;
  productId: string;
  name: string;
  optionIds: string[];
  /** Nombres de las opciones elegidas, para mostrarlas. */
  optionNames: string[];
  quantity: number;
  notes: string;
};

export const MAX_QUANTITY = 99;

/**
 * Agrega un producto. Si ya hay una línea con el mismo producto y las mismas opciones (y sin
 * nota), suma una unidad en vez de crear otra línea.
 */
export function addLine(lines: readonly CartLine[], line: Omit<CartLine, "key" | "quantity" | "notes">, key: string): CartLine[] {
  const sameOptions = (other: CartLine) =>
    other.productId === line.productId &&
    other.notes === "" &&
    other.optionIds.length === line.optionIds.length &&
    [...other.optionIds].sort().join() === [...line.optionIds].sort().join();
  const existing = lines.find(sameOptions);
  if (existing && existing.quantity < MAX_QUANTITY) {
    return lines.map((other) => (other === existing ? { ...other, quantity: other.quantity + 1 } : other));
  }
  return [...lines, { ...line, key, quantity: 1, notes: "" }];
}

/** Cambia la cantidad (entre 1 y 99). Para quitar la línea, usar removeLine. */
export function setQuantity(lines: readonly CartLine[], key: string, quantity: number): CartLine[] {
  const value = Math.min(MAX_QUANTITY, Math.max(1, Math.round(quantity)));
  return lines.map((line) => (line.key === key ? { ...line, quantity: value } : line));
}

export function setNotes(lines: readonly CartLine[], key: string, notes: string): CartLine[] {
  return lines.map((line) => (line.key === key ? { ...line, notes: notes.slice(0, 200) } : line));
}

export function removeLine(lines: readonly CartLine[], key: string): CartLine[] {
  return lines.filter((line) => line.key !== key);
}

export function itemCount(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

/** Lo que se envía a la API: producto, cantidad, opciones y nota. Nunca precios. */
export function toOrderItems(lines: readonly CartLine[]) {
  return lines.map((line) => ({
    productId: line.productId,
    quantity: line.quantity,
    optionIds: line.optionIds,
    ...(line.notes.trim() !== "" && { notes: line.notes.trim() }),
  }));
}
