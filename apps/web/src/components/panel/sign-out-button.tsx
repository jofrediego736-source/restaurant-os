"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";

/** Cierra la sesión de este navegador y vuelve a /ingresar (aunque la API no responda). */
export function SignOutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={loading}
      onClick={async () => {
        setLoading(true);
        // Si la sesión ya había expirado, la API responde 401: igual se vuelve a /ingresar.
        await api("/auth/sign-out", { method: "POST" }).catch(() => undefined);
        router.replace("/ingresar");
      }}
    >
      Cerrar sesión
    </Button>
  );
}
