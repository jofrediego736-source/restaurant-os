"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api, ApiError } from "@/lib/api/client";
import type { InvitationPreview, Me } from "@/lib/api/types";
import { formatDateTime } from "@/lib/date";
import { useAction } from "@/lib/use-action";

type State =
  | { status: "loading" }
  | { status: "invalid"; message: string }
  | { status: "ready"; invitation: InvitationPreview; me: Me | null };

/**
 * Aceptar una invitación desde el enlace. Sin cuenta: nombre y contraseña, y la API deja la sesión
 * iniciada. Con cuenta: hay que haber ingresado con el email invitado (se vuelve aquí al ingresar).
 */
export function AcceptInvitation() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const accept = useAction();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const invitationPath = `/invitations/${encodeURIComponent(token)}`;
  const returnHere = `/ingresar?volver=${encodeURIComponent(`/invitacion/${token}`)}`;

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<InvitationPreview>(invitationPath, { signal: controller.signal }),
      // Sin sesión, /auth/me responde 401: no es un error para esta pantalla.
      api<Me>("/auth/me", { signal: controller.signal }).catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          return null;
        }
        throw caught;
      }),
    ])
      .then(([invitation, me]) => setState({ status: "ready", invitation, me }))
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === "AbortError") {
          return;
        }
        setState({ status: "invalid", message: caught instanceof ApiError ? caught.message : "No se pudo cargar la invitación." });
      });
    return () => controller.abort();
  }, [invitationPath]);

  if (state.status === "loading") {
    return <Spinner label="Cargando la invitación…" />;
  }
  if (state.status === "invalid") {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="error">{state.message}</Alert>
        <p className="text-sm text-slate-600">Pide a quien te invitó que te envíe un enlace nuevo.</p>
      </div>
    );
  }

  const { invitation, me } = state;
  const signedInAsInvited = me !== null && me.email.toLowerCase() === invitation.email.toLowerCase();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await accept.run(async () => {
      const body = invitation.accountExists ? {} : { name: name.trim(), password };
      const updated = await api<Me>(`${invitationPath}/accept`, { method: "POST", body });
      // Al panel del local recién unido; si no se reconoce, a la lista de locales.
      const joined = updated.organizations.find((organization) => organization.name === invitation.organization.name);
      router.push(joined ? `/panel/${joined.id}` : "/panel");
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <dl className="grid gap-2 rounded-lg bg-slate-50 p-4 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-slate-600">Local</dt>
          <dd className="font-semibold text-slate-900">{invitation.organization.name}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-slate-600">Rol</dt>
          <dd className="font-semibold text-slate-900">{invitation.role.name}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-slate-600">Para</dt>
          <dd className="break-all font-semibold text-slate-900">{invitation.email}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-slate-600">Vence</dt>
          <dd className="text-slate-900">{formatDateTime(invitation.expiresAt)}</dd>
        </div>
      </dl>

      {accept.error && <Alert tone="error">{accept.error}</Alert>}

      {!invitation.accountExists ? (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-sm text-slate-700">Crea tu cuenta para entrar al local.</p>
          <TextField label="Email" value={invitation.email} readOnly disabled />
          <TextField label="Tu nombre" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} autoComplete="name" autoFocus />
          <TextField
            label="Contraseña"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            autoComplete="new-password"
            hint="Al menos 12 caracteres. Una frase larga es más segura y fácil de recordar."
          />
          <Button type="submit" loading={accept.pending} disabled={name.trim() === "" || password.length < 12}>
            Crear cuenta y entrar
          </Button>
        </form>
      ) : signedInAsInvited ? (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-sm text-slate-700">Ingresaste como {me.email}.</p>
          <Button type="submit" loading={accept.pending}>
            Aceptar invitación
          </Button>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-700">
            {me
              ? `Ingresaste como ${me.email}, pero la invitación es para ${invitation.email}. Ingresa con esa cuenta para aceptarla.`
              : `Ya existe una cuenta con ${invitation.email}. Ingresa con ella para aceptar la invitación.`}
          </p>
          <Link
            href={returnHere}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
          >
            Ingresar con {invitation.email}
          </Link>
        </div>
      )}
    </div>
  );
}
