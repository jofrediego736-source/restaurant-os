"use client";

import { useCallback, useState } from "react";
import { ApiError } from "./api/client";

/**
 * Ejecuta una acción (crear, editar, borrar…) mostrando que está en curso y el error de la API
 * si falla. `run` devuelve true si la acción terminó bien.
 */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<void>): Promise<boolean> => {
    setPending(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Ocurrió un error inesperado. Intenta de nuevo.");
      return false;
    } finally {
      setPending(false);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);
  return { run, pending, error, clearError };
}
