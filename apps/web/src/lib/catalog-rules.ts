/** Regla de un grupo de opciones en palabras, para el personal. */
export function selectionRule(minSelect: number, maxSelect: number): string {
  if (minSelect === maxSelect) {
    return `Elige ${minSelect} (obligatorio)`;
  }
  if (minSelect === 0) {
    return maxSelect === 1 ? "Elige 1 (opcional)" : `Hasta ${maxSelect} (opcional)`;
  }
  return `Entre ${minSelect} y ${maxSelect}`;
}

/** Lee un monto escrito por la persona ("4.990", "$4990") como entero; null si no es válido. */
export function parseAmount(text: string): number | null {
  const digits = text.replace(/[\s.$]/g, "");
  if (!/^\d{1,9}$/.test(digits)) {
    return null;
  }
  return Number(digits);
}

/** Mueve un elemento una posición arriba (-1) o abajo (+1). Devuelve los IDs en el nuevo orden. */
export function moveId(ids: readonly string[], id: string, direction: -1 | 1): string[] {
  const index = ids.indexOf(id);
  const target = index + direction;
  if (index === -1 || target < 0 || target >= ids.length) {
    return [...ids];
  }
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
