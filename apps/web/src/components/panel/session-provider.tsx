"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiError } from "@/lib/api/client";
import type { Me } from "@/lib/api/types";

type Session = { me: Me; refresh: () => Promise<void> };

const SessionContext = createContext<Session | null>(null);

/**
 * Carga el usuario actual una vez para todo el panel. Sin sesión válida (expirada, cerrada en
 * otro dispositivo o pendiente del segundo factor), vuelve a /ingresar.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Sin sesión válida vuelve a /ingresar; cualquier otro error se muestra con un botón para reintentar. */
  const handleError = useCallback(
    (caught: unknown) => {
      if (caught instanceof ApiError && caught.status === 401) {
        router.replace("/ingresar");
        return;
      }
      setError(caught instanceof ApiError ? caught.message : "No se pudo cargar tu cuenta.");
    },
    [router],
  );

  /** Vuelve a consultar la cuenta (por ejemplo, después de cambiar de rol o de local). */
  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>("/auth/me"));
      setError(null);
    } catch (caught) {
      handleError(caught);
    }
  }, [handleError]);

  // Carga inicial: el estado solo cambia en los callbacks de la petición, no en el cuerpo del efecto.
  useEffect(() => {
    const controller = new AbortController();
    api<Me>("/auth/me", { signal: controller.signal })
      .then((current) => {
        setMe(current);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) {
          handleError(caught);
        }
      });
    return () => controller.abort();
  }, [handleError]);

  if (error) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4">
        <Alert tone="error">{error}</Alert>
        <Button variant="secondary" onClick={() => void refresh()}>
          Reintentar
        </Button>
      </main>
    );
  }
  if (!me) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <Spinner label="Cargando tu cuenta…" />
      </main>
    );
  }
  return <SessionContext value={{ me, refresh }}>{children}</SessionContext>;
}

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) {
    throw new Error("useSession debe usarse dentro de SessionProvider");
  }
  return session;
}
