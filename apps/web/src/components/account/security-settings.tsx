"use client";

import { toDataURL } from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { useSession } from "@/components/panel/session-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { MfaEnrollment, MfaStatus, RecoveryCodes } from "@/lib/api/types";
import { codeBody, formatSecret, normalizeCode, recoveryCodesFile } from "@/lib/mfa";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";

/**
 * Segundo factor de la propia cuenta: cada persona lo activa para sí misma. Desactivarlo o
 * regenerar los códigos exige un código vigente (de la app o de recuperación).
 */
export function SecuritySettings() {
  const status = useApiData<MfaStatus>("/auth/mfa");
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [stepUp, setStepUp] = useState<"regenerate" | "disable" | null>(null);
  const start = useAction();

  if (status.error) {
    return <Alert tone="error">{status.error}</Alert>;
  }
  if (!status.data) {
    return <Spinner label="Cargando…" />;
  }

  function finish() {
    setEnrollment(null);
    setCodes(null);
    setStepUp(null);
    status.reload();
  }

  if (codes) {
    return <RecoveryCodesPanel codes={codes} onDone={finish} />;
  }

  return (
    <Card className="flex max-w-2xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">Segundo factor</h2>
        <Badge tone={status.data.enabled ? "success" : "warning"}>{status.data.enabled ? "Activado" : "Desactivado"}</Badge>
      </div>
      <p className="text-sm text-slate-600">
        Además de la contraseña, al ingresar se pide un código de 6 dígitos de una app autenticadora en tu celular (Google
        Authenticator, Microsoft Authenticator, 1Password…). Aunque alguien conozca tu contraseña, no podrá entrar sin tu celular.
      </p>

      {start.error && <Alert tone="error">{start.error}</Alert>}

      {!status.data.enabled && !enrollment && (
        <Button
          className="self-start"
          loading={start.pending}
          onClick={() => void start.run(async () => setEnrollment(await api<MfaEnrollment>("/auth/mfa/enroll", { method: "POST" })))}
        >
          Activar segundo factor
        </Button>
      )}
      {enrollment && <EnrollmentSteps enrollment={enrollment} onConfirmed={setCodes} onCancel={() => setEnrollment(null)} />}

      {status.data.enabled && (
        <>
          <p className="text-sm text-slate-700">
            Te quedan <strong>{status.data.remainingRecoveryCodes}</strong> códigos de recuperación. Úsalos si pierdes el celular.
          </p>
          {stepUp ? (
            <StepUpForm
              action={stepUp}
              onCancel={() => setStepUp(null)}
              onDone={(newCodes) => (newCodes ? setCodes(newCodes) : finish())}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setStepUp("regenerate")}>
                Generar códigos nuevos
              </Button>
              <Button variant="ghost" onClick={() => setStepUp("disable")}>
                Desactivar
              </Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * Activación: en el celular, el botón abre la app autenticadora (no se puede escanear la propia
 * pantalla); en pantallas anchas va primero el QR. La clave sirve en ambos casos.
 */
function EnrollmentSteps({
  enrollment,
  onConfirmed,
  onCancel,
}: {
  enrollment: MfaEnrollment;
  onConfirmed: (codes: string[]) => void;
  onCancel: () => void;
}) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const confirm = useAction();

  useEffect(() => {
    let active = true;
    // El QR se dibuja en el navegador: la clave no pasa por ningún servicio externo.
    toDataURL(enrollment.uri, { margin: 1, width: 224 })
      .then((url) => {
        if (active) {
          setQr(url);
        }
      })
      .catch(() => {
        // Sin QR quedan el botón y la clave.
      });
    return () => {
      active = false;
    };
  }, [enrollment.uri]);

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await confirm.run(async () => {
      const result = await api<RecoveryCodes>("/auth/mfa/confirm", { method: "POST", body: { code: normalizeCode(code) } });
      onConfirmed(result.recoveryCodes);
    });
  }

  return (
    <div className="flex flex-col gap-5 border-t border-slate-100 pt-4">
      <p className="text-sm font-semibold text-slate-900">1. Agrega tu cuenta a la app autenticadora</p>
      <div className="flex flex-col gap-5">
        <div className="order-1 flex flex-col gap-2 md:order-2">
          <a
            href={enrollment.uri}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover md:hidden"
          >
            Agregar a mi app autenticadora
          </a>
          <p className="text-sm text-slate-600">
            <span className="md:hidden">Si el botón no abre ninguna app, </span>
            <span className="hidden md:inline">También puedes </span>
            ingresar esta clave a mano en la app (opción &quot;Ingresar clave&quot;):
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-lg bg-slate-100 px-3 py-2 font-mono text-sm tracking-wider break-all text-slate-900">{formatSecret(enrollment.secret)}</code>
            <Button variant="secondary" onClick={() => void copySecret()}>
              {copied ? "Copiada" : "Copiar clave"}
            </Button>
          </div>
        </div>
        <div className="order-2 flex flex-col items-start gap-2 md:order-1">
          <p className="text-sm text-slate-600">
            <span className="md:hidden">¿Configuras desde otro dispositivo? Escanea este código con la app.</span>
            <span className="hidden md:inline">Escanea este código con la app de tu celular.</span>
          </p>
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element -- imagen generada en el navegador (data URL), no un archivo optimizable
            <img src={qr} alt="Código QR para la app autenticadora" width={224} height={224} className="rounded-lg border border-slate-200" />
          ) : (
            <Spinner label="Generando el código QR…" />
          )}
        </div>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3 border-t border-slate-100 pt-4">
        <p className="text-sm font-semibold text-slate-900">2. Escribe el código de 6 dígitos que muestra la app</p>
        {confirm.error && <Alert tone="error">{confirm.error}</Alert>}
        <TextField label="Código" value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={confirm.pending} disabled={!/^\d{6}$/.test(normalizeCode(code))}>
            Activar
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Pide un código vigente antes de regenerar los códigos o desactivar el segundo factor. */
function StepUpForm({
  action,
  onCancel,
  onDone,
}: {
  action: "regenerate" | "disable";
  onCancel: () => void;
  onDone: (codes: string[] | null) => void;
}) {
  const [value, setValue] = useState("");
  const { run, pending, error } = useAction();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action === "disable" && !window.confirm("¿Desactivar el segundo factor? Tu cuenta quedará protegida solo por la contraseña.")) {
      return;
    }
    await run(async () => {
      if (action === "regenerate") {
        const result = await api<RecoveryCodes>("/auth/mfa/recovery-codes", { method: "POST", body: codeBody(value) });
        onDone(result.recoveryCodes);
      } else {
        await api("/auth/mfa", { method: "DELETE", body: codeBody(value) });
        onDone(null);
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3">
      <p className="text-sm text-slate-700">
        {action === "regenerate"
          ? "Los códigos de recuperación actuales dejarán de servir. Para confirmar que eres tú:"
          : "Para confirmar que eres tú:"}
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      <TextField
        label="Código de la app (o uno de recuperación)"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        autoComplete="one-time-code"
        maxLength={64}
        autoFocus
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={pending} disabled={value.trim() === ""}>
          {action === "regenerate" ? "Generar códigos nuevos" : "Desactivar"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

/** Los códigos de recuperación se muestran una sola vez: copiar o descargar antes de seguir. */
function RecoveryCodesPanel({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { me } = useSession();
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setSaved(true);
    } catch {
      setCopied(false);
    }
  }

  function download() {
    const blob = new Blob([recoveryCodesFile(codes, me.email, new Date())], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "restaurant-os-codigos-de-recuperacion.txt";
    link.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  }

  return (
    <Card className="flex max-w-2xl flex-col gap-4">
      <Alert tone="success">Listo. Guarda ahora tus códigos de recuperación.</Alert>
      <p className="text-sm text-slate-700">
        Si pierdes el celular, cada código te permite ingresar <strong>una vez</strong>. No se vuelven a mostrar: guárdalos en un lugar
        seguro (un gestor de contraseñas o impresos).
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-4 font-mono text-sm sm:grid-cols-3">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void copy()}>
          {copied ? "Copiados" : "Copiar códigos"}
        </Button>
        <Button variant="secondary" onClick={download}>
          Descargar .txt
        </Button>
        <Button
          onClick={() => {
            if (saved || window.confirm("¿Ya guardaste los códigos? No se volverán a mostrar.")) {
              onDone();
            }
          }}
        >
          Ya los guardé
        </Button>
      </div>
    </Card>
  );
}
