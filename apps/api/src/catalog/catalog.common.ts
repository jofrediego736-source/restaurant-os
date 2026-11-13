import { NotFoundException } from '@nestjs/common';
import { badRequest, conflict, isUniqueViolation } from '../common/errors.js';
import { isUuid } from '../common/uuid.js';

/** Los textos opcionales enviados vacíos ("") se guardan como null. */
export function emptyToNull<T extends Record<string, unknown>>(input: T, fields: readonly (keyof T)[]): T {
  const result = { ...input };
  for (const field of fields) {
    if (result[field] === '') {
      result[field] = null as T[keyof T];
    }
  }
  return result;
}

/** 404 si el id no es un UUID: no se consulta la base de datos con valores imposibles. */
export function assertUuid(id: string, message: string): void {
  if (!isUuid(id)) {
    throw new NotFoundException(message);
  }
}

/** Siguiente posición al final de una lista (0 si está vacía). */
export function nextPosition(maxSortOrder: number | null | undefined): number {
  return (maxSortOrder ?? -1) + 1;
}

/**
 * Un reordenamiento debe traer exactamente los elementos actuales, ni más ni menos:
 * así dos personas editando a la vez no dejan elementos con posiciones mezcladas sin saberlo.
 */
export function assertSameItems(current: readonly string[], requested: readonly string[]): void {
  const requestedSet = new Set(requested);
  if (current.length !== requested.length || current.some((id) => !requestedSet.has(id))) {
    throw badRequest(
      'REORDER_MISMATCH',
      'La lista debe incluir exactamente los elementos actuales. Recarga e inténtalo de nuevo.',
    );
  }
}

/** Duplicados que se cuelan entre la comprobación previa y la escritura (dos peticiones a la vez). */
export function translateUniqueViolation(error: unknown): unknown {
  return isUniqueViolation(error)
    ? conflict('CATALOG_DUPLICATE', 'Ya existe un elemento con esos datos en el catálogo')
    : error;
}
