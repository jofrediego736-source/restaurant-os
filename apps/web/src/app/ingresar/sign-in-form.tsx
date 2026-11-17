"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { api, ApiError } from "@/lib/api/client";
import type { Me, SignInResponse } from "@/lib/api/types";
import { safeReturnPath } from "@/lib/return-path";
import { useRegistrationOpen } from "@/lib/use-registration";
import { APP_NAME } from "@/lib/brand";

/**
 * Ingreso en dos pasos: email y contraseña; luego, si la cuenta tiene segundo factor, el código
 * de la app autenticadora (o uno de recuperación).
 */
export function SignInForm() {
  const router = useRouter();
  const registrationOpen = useRegistrationOpen();
  const [step, setStep] = useState<"credentials" | "mfa">("credentials");
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>, send: (form: FormData) => Promise<void>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await send(new FormData(event.currentTarget));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Ocurrió un error inesperado. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  /** Después de ingresar: la ruta de `?volver=` (p. ej. una invitación) o el panel. */
  function goNext() {
    router.push(safeReturnPath(new URLSearchParams(window.location.search).get("volver")) ?? "/panel");
  }

  async function signIn(form: FormData) {
    const result = await api<SignInResponse>("/auth/sign-in", {
      method: "POST",
      body: { email: form.get("email"), password: form.get("password") },
    });
    if ("mfaRequired" in result) {
      setStep("mfa");
      return;
    }
    goNext();
  }

  async function verify(form: FormData) {
    const value = String(form.get("code") ?? "").replace(/\s/g, "");
    await api<Me>("/auth/mfa/verify", {
      method: "POST",
      body: useRecoveryCode ? { recoveryCode: value } : { code: value },
    });
    goNext();
  }

  if (step === "mfa") {
    return (
      <form onSubmit={(event) => submit(event, verify)} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-slate-700">
          {useRecoveryCode
            ? "Ingresa uno de tus códigos de recuperación. Cada uno sirve una sola vez."
            : "Ingresa el código de 6 dígitos de tu app autenticadora."}
        </p>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField
          key={useRecoveryCode ? "recovery" : "totp"}
          label={useRecoveryCode ? "Código de recuperación" : "Código"}
          name="code"
          required
          autoFocus
          autoComplete="one-time-code"
          inputMode={useRecoveryCode ? "text" : "numeric"}
          maxLength={useRecoveryCode ? 64 : 7}
        />
        <Button type="submit" loading={loading}>
          Verificar
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setUseRecoveryCode((current) => !current);
            setError(null);
          }}
        >
          {useRecoveryCode ? "Usar el código de la app" : "Usar un código de recuperación"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={(event) => submit(event, signIn)} className="flex flex-col gap-4" noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      <TextField label="Email" name="email" type="email" required autoComplete="email" autoFocus />
      <TextField label="Contraseña" name="password" type="password" required autoComplete="current-password" />
      <Button type="submit" loading={loading}>
        Ingresar
      </Button>
      {registrationOpen && (
        <p className="text-center text-sm text-slate-600">
          ¿Tu local aún no usa {APP_NAME}?{" "}
          <Link href="/registro" className="font-medium text-brand hover:underline">
            Regístralo
          </Link>
        </p>
      )}
    </form>
  );
}
