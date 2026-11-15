/** Reglas para elegir opciones de un producto en el punto de venta (las mismas que valida la API). */

export type SelectableGroup = { id: string; name: string; minSelect: number; maxSelect: number; optionIds: string[] };

/**
 * Marca o desmarca una opción. En un grupo de una sola elección (máximo 1), elegir otra opción
 * reemplaza la anterior. En los demás, no deja pasar del máximo.
 */
export function toggleOption(selected: readonly string[], group: SelectableGroup, optionId: string): string[] {
  const inGroup = selected.filter((id) => group.optionIds.includes(id));
  const others = selected.filter((id) => !group.optionIds.includes(id));
  if (inGroup.includes(optionId)) {
    return [...others, ...inGroup.filter((id) => id !== optionId)];
  }
  if (group.maxSelect === 1) {
    return [...others, optionId];
  }
  if (inGroup.length >= group.maxSelect) {
    return [...selected];
  }
  return [...others, ...inGroup, optionId];
}

/** El primer grupo que no cumple su mínimo o máximo, o null si la elección es válida. */
export function firstInvalidGroup(groups: readonly SelectableGroup[], selected: readonly string[]): SelectableGroup | null {
  return (
    groups.find((group) => {
      const count = selected.filter((id) => group.optionIds.includes(id)).length;
      return count < group.minSelect || count > group.maxSelect;
    }) ?? null
  );
}
