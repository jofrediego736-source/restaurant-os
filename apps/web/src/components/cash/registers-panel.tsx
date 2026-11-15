"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { CashRegister, CashSessionDetail } from "@/lib/api/types";
import { parseAmount } from "@/lib/catalog-rules";
import { formatDateTime } from "@/lib/date";
import { formatMoney } from "@/lib/format";
import { useAction } from "@/lib/use-action";

/** Cajas de la sucursal: abrir turno (cash.operate) y crear o archivar cajas (cash_registers.manage). */
export function RegistersPanel({
  branchPath,
  registers,
  canOperate,
  canManage,
  selectedSessionId,
  onSelectSession,
  onChanged,
}: {
  branchPath: string;
  registers: CashRegister[];
  canOperate: boolean;
  canManage: boolean;
  selectedSessionId: string | null;
  onSelectSession: (sessionId: string) => void;
  onChanged: () => void;
}) {
  const [opening, setOpening] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [newName, setNewName] = useState("");
  const { run, pending, error } = useAction();
  const visible = registers.filter((register) => register.isActive || canManage);

  async function createRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(() => api(`${branchPath}/cash-registers`, { method: "POST", body: { name: newName } }))) {
      setNewName("");
      onChanged();
    }
  }

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renaming) {
      return;
    }
    if (await run(() => api(`${branchPath}/cash-registers/${renaming.id}`, { method: "PATCH", body: { name: renaming.name } }))) {
      setRenaming(null);
      onChanged();
    }
  }

  async function toggleArchived(register: CashRegister) {
    if (await run(() => api(`${branchPath}/cash-registers/${register.id}`, { method: "PATCH", body: { isActive: !register.isActive } }))) {
      onChanged();
    }
  }

  return (
    <Card className="flex flex-col gap-4 p-4">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Cajas</h2>
      {error && <Alert tone="error">{error}</Alert>}
      {visible.length === 0 && <p className="text-sm text-slate-600">Esta sucursal no tiene cajas activas.</p>}
      <ul className="flex flex-col gap-3">
        {visible.map((register) => {
          const open = register.openSession;
          return (
          <li key={register.id} className="rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-slate-900">
                {register.name} {!register.isActive && <Badge>Archivada</Badge>}
              </p>
              {open ? (
                <Badge tone="success">Abierta</Badge>
              ) : (
                register.isActive && <Badge>Cerrada</Badge>
              )}
            </div>
            {open && (
              <p className="mt-1 text-xs text-slate-600">
                Abierta por {open.openedBy?.name ?? "—"} · {formatDateTime(open.openedAt)}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {open && (
                <Button variant={selectedSessionId === open.id ? "primary" : "secondary"} onClick={() => onSelectSession(open.id)}>
                  Ver turno
                </Button>
              )}
              {!open && register.isActive && canOperate && opening !== register.id && (
                <Button variant="secondary" onClick={() => setOpening(register.id)}>
                  Abrir turno
                </Button>
              )}
              {canManage && renaming?.id !== register.id && (
                <Button variant="ghost" onClick={() => setRenaming({ id: register.id, name: register.name })}>
                  Renombrar
                </Button>
              )}
              {canManage && !open && (
                <Button variant="ghost" disabled={pending} onClick={() => void toggleArchived(register)}>
                  {register.isActive ? "Archivar" : "Reactivar"}
                </Button>
              )}
            </div>
            {renaming?.id === register.id && (
              <form onSubmit={rename} className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3">
                <TextField
                  label="Nombre de la caja"
                  value={renaming.name}
                  onChange={(event) => setRenaming({ id: register.id, name: event.target.value })}
                  maxLength={60}
                  autoFocus
                />
                <div className="flex gap-2">
                  <Button type="submit" loading={pending} disabled={renaming.name.trim() === ""}>
                    Guardar
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>
                    Cancelar
                  </Button>
                </div>
              </form>
            )}
            {opening === register.id && (
              <OpenSessionForm
                branchPath={branchPath}
                register={register}
                onCancel={() => setOpening(null)}
                onOpened={(session) => {
                  setOpening(null);
                  onChanged();
                  onSelectSession(session.id);
                }}
              />
            )}
          </li>
          );
        })}
      </ul>
      {canManage && (
        <form onSubmit={createRegister} className="flex flex-col gap-2 border-t border-slate-100 pt-4">
          <TextField label="Nueva caja" value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={60} hint='Por ejemplo "Caja 2" o "Barra".' />
          <Button type="submit" variant="secondary" loading={pending} disabled={newName.trim() === ""}>
            Agregar caja
          </Button>
        </form>
      )}
    </Card>
  );
}

/** Abrir un turno con el fondo inicial (sugerido: lo que quedó en el cajón al cerrar el anterior). */
function OpenSessionForm({
  branchPath,
  register,
  onCancel,
  onOpened,
}: {
  branchPath: string;
  register: CashRegister;
  onCancel: () => void;
  onOpened: (session: CashSessionDetail) => void;
}) {
  const [floatText, setFloatText] = useState(String(register.suggestedOpeningFloat ?? 0));
  const [notes, setNotes] = useState("");
  const { run, pending, error } = useAction();
  const openingFloat = parseAmount(floatText);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (openingFloat === null) {
      return;
    }
    await run(async () => {
      const session = await api<CashSessionDetail>(`${branchPath}/cash-sessions`, {
        method: "POST",
        body: { registerId: register.id, openingFloat, ...(notes.trim() && { notes: notes.trim() }) },
      });
      onOpened(session);
    });
  }

  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-3 border-t border-slate-100 pt-3">
      {error && <Alert tone="error">{error}</Alert>}
      <TextField
        label="Fondo inicial (efectivo en el cajón)"
        value={floatText}
        onChange={(event) => setFloatText(event.target.value)}
        inputMode="numeric"
        autoFocus
        hint={
          register.suggestedOpeningFloat !== null
            ? `Sugerido: ${formatMoney(register.suggestedOpeningFloat)}, lo que quedó al cerrar el turno anterior.`
            : "Cuenta el efectivo con que abres la caja."
        }
        error={openingFloat === null ? "Escribe el monto en pesos, sin decimales" : undefined}
      />
      <TextField label="Nota (opcional)" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={300} />
      <div className="flex gap-2">
        <Button type="submit" loading={pending} disabled={openingFloat === null}>
          Abrir turno
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
