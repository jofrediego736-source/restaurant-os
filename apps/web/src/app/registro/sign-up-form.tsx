"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { api, ApiError } from "@/lib/api/client";
import { slugify } from "@/lib/format";
import type { Me } from "@/lib/api/types";

/** Registro: crea el local (con sus roles, su sucursal y su caja iniciales) y la cuenta del Dueño. */
export function SignUpForm() {
  const router = useRouter();
  const [organizationName, setOrganizationName] = useState("");
  const [slug, setSlug] = useState("");
  // Mientras la persona no edite el identificador, se sugiere a partir del nombre.
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    const form = new FormData(event.currentTarget);
    try {
      await api<Me>("/auth/sign-up", {
        method: "POST",
        body: {
          organizationName,
          slug,
          name: form.get("name"),
          email: form.get("email"),
          password: form.get("password"),
        },
      });
      router.push("/panel");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Ocurrió un error inesperado. Intenta de nuevo.");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      <TextField
        label="Nombre del local"
        name="organizationName"
        required
        maxLength={120}
        value={organizationName}
        onChange={(event) => {
          setOrganizationName(event.target.value);
          if (!slugEdited) {
            setSlug(slugify(event.target.value));
          }
        }}
      />
      <TextField
        label="Identificador del local"
        name="slug"
        required
        maxLength={60}
        hint="Minúsculas, números y guiones. Se usará en la dirección de tu tienda."
        value={slug}
        onChange={(event) => {
          setSlugEdited(true);
          setSlug(event.target.value.toLowerCase());
        }}
      />
      <TextField label="Tu nombre" name="name" required maxLength={120} autoComplete="name" />
      <TextField label="Email" name="email" type="email" required autoComplete="email" />
      <TextField
        label="Contraseña"
        name="password"
        type="password"
        required
        minLength={12}
        maxLength={128}
        autoComplete="new-password"
        hint="Al menos 12 caracteres. Una frase larga es más segura y fácil de recordar."
      />
      <Button type="submit" loading={loading}>
        Crear local
      </Button>
      <p className="text-center text-sm text-slate-600">
        ¿Ya tienes cuenta?{" "}
        <Link href="/ingresar" className="font-medium text-brand hover:underline">
          Ingresa
        </Link>
      </p>
    </form>
  );
}
