"use client";

import { useEffect, useState } from "react";
import { api } from "./api/client";

/**
 * Si se puede registrar un local nuevo. En la instalación en el PC de un local, el registro se
 * cierra cuando ya existe uno. null mientras se consulta; ante un error se asume abierto (la API
 * igual rechaza el registro si está cerrado).
 */
export function useRegistrationOpen(): boolean | null {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<{ open: boolean }>("/auth/registration", { signal: controller.signal })
      .then((result) => setOpen(result.open))
      .catch((caught: unknown) => {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) {
          setOpen(true);
        }
      });
    return () => controller.abort();
  }, []);
  return open;
}
