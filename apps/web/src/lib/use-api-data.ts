"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "./api/client";

type State<T> = { path: string | null; data?: T; error?: string };

/**
 * Carga datos de la API para un componente. `reload()` vuelve a consultar (manteniendo los datos
 * actuales en pantalla mientras llega la respuesta) y `setData()` actualiza la copia local después
 * de una acción, sin esperar otra consulta. Con `path` null no consulta nada.
 */
export function useApiData<T>(path: string | null) {
  const [state, setState] = useState<State<T>>({ path: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) {
      return;
    }
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then((data) => setState({ path, data }))
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === "AbortError") {
          return;
        }
        setState({ path, error: caught instanceof ApiError ? caught.message : "No se pudieron cargar los datos." });
      });
    return () => controller.abort();
  }, [path, version]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  const setData = useCallback((data: T) => setState({ path, data }), [path]);

  // Al cambiar de ruta, los datos de la anterior no se muestran.
  const current: State<T> = state.path === path ? state : { path };
  return {
    data: current.data,
    error: current.error,
    loading: path !== null && current.data === undefined && current.error === undefined,
    reload,
    setData,
  };
}

/** Lo que devuelve useApiData, para pasarlo a componentes hijos. */
export type ApiData<T> = ReturnType<typeof useApiData<T>>;
