"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { CashSessionDetail, SessionTotals } from "@/lib/api/types";
import { parseAmount } from "@/lib/catalog-rules";
import { describeDifference, formatDateTime } from "@/lib/date";
import { formatMoney } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";

/**
 * Un turno: movimientos de efectivo, totales y cierre. Mientras está abierto, lo esperado solo lo
 * ve quien tiene cash.view (cierre ciego): el cajero cuenta sin saber cuánto debería haber.
 */
export function SessionView({
  branchPath,
  sessionId,
  canOperate,
  onChanged,
}: {
  branchPath: string;
  sessionId: string;
  canOperate: boolean;
  /** Algo cambió (movimiento o cierre): la lista de cajas y el historial deben recargarse. */
  onChanged: () => void;
}) {
  const session = useApiData<CashSessionDetail>(`${branchPath}/cash-sessions/${sessionId}`);

  if (session.error) {
    return <Alert tone="error">{session.error}</Alert>;
  }
  if (!session.data) {
    return <Spinner label="Cargando el turno…" />;
  }
  const data = session.data;
  const isOpen = data.status === "OPEN";

  return (
    <Card className="flex flex-col gap-5 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{data.register.name}</h2>
          <p className="text-sm text-slate-600">
            Abierta por {data.openedBy?.name ?? "—"} · {formatDateTime(data.openedAt)} · fondo {formatMoney(data.openingFloat)}
          </p>
          {data.openingNotes && <p className="text-sm text-slate-600">Nota: {data.openingNotes}</p>}
        </div>
        <Badge tone={isOpen ? "success" : "neutral"}>{isOpen ? "Abierta" : "Cerrada"}</Badge>
      </div>

      {data.closing && (
        <Alert tone={data.closing.difference === 0 ? "success" : "error"}>
          <p className="font-semibold">{describeDifference(data.closing.difference, formatMoney)}</p>
          <p>
            Contado {formatMoney(data.closing.countedCash)} · esperado {formatMoney(data.closing.expectedCash)} · cerrada por{" "}
            {data.closing.closedBy?.name ?? "—"} el {formatDateTime(data.closing.closedAt)}
          </p>
          {data.closing.notes && <p>Comentario: {data.closing.notes}</p>}
          {data.closing.cashLeftInDrawer !== null && <p>Quedó en el cajón: {formatMoney(data.closing.cashLeftInDrawer)}</p>}
        </Alert>
      )}

      {data.totals ? (
        <Totals totals={data.totals} openingFloat={data.openingFloat} />
      ) : (
        <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          Cierre ciego: lo esperado se mostrará al cerrar el turno. Cuenta el efectivo del cajón sin mirar el sistema.
        </p>
      )}

      <section aria-labelledby="movements-title" className="flex flex-col gap-3">
        <h3 id="movements-title" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          Movimientos de efectivo
        </h3>
        {data.movements.length === 0 ? (
          <p className="text-sm text-slate-600">Sin movimientos.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.movements.map((movement) => (
              <li key={movement.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <span className={movement.type === "IN" ? "font-semibold text-emerald-700" : "font-semibold text-red-700"}>
                    {movement.type === "IN" ? "Entrada" : "Salida"} {formatMoney(movement.amount)}
                  </span>{" "}
                  · {movement.reason}
                </span>
                <span className="text-xs text-slate-500">
                  {movement.createdBy?.name ?? "—"} · {formatDateTime(movement.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {isOpen && canOperate && <MovementForm branchPath={branchPath} sessionId={sessionId} onSaved={(updated) => { session.setData(updated); onChanged(); }} />}
      </section>

      {isOpen && canOperate && (
        <CloseForm
          branchPath={branchPath}
          sessionId={sessionId}
          expectedCash={data.totals?.expectedCash ?? null}
          onClosed={(updated) => {
            session.setData(updated);
            onChanged();
          }}
        />
      )}
    </Card>
  );
}

function Totals({ totals, openingFloat }: { totals: SessionTotals; openingFloat: number }) {
  return (
    <section aria-labelledby="totals-title" className="flex flex-col gap-3">
      <h3 id="totals-title" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        Totales del turno
      </h3>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Esperado en el cajón" value={formatMoney(totals.expectedCash)} strong />
        <Stat label="Ventas" value={formatMoney(totals.salesTotal)} />
        <Stat label="Propinas" value={formatMoney(totals.tipsTotal)} />
        <Stat label="Pagos" value={`${totals.paymentsCount}${totals.voidedCount ? ` (+${totals.voidedCount} anulados)` : ""}`} />
      </dl>
      <p className="text-xs text-slate-500">
        Esperado = fondo {formatMoney(openingFloat)} + efectivo cobrado (con propina) + entradas {formatMoney(totals.cashIn)} − salidas{" "}
        {formatMoney(totals.cashOut)}.
      </p>
      {totals.byMethod.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {totals.byMethod.map((method) => (
            <li key={method.methodId} className="flex justify-between gap-2 py-1.5">
              <span>
                {method.name} <span className="text-slate-500">· {method.count} pagos</span>
              </span>
              <span>
                {formatMoney(method.amount)}
                {method.tips > 0 && <span className="text-slate-500"> + {formatMoney(method.tips)} propina</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={strong ? "text-lg font-bold text-slate-900" : "font-semibold text-slate-900"}>{value}</dd>
    </div>
  );
}

/** Entrada o salida de efectivo que no es una venta, siempre con motivo. */
function MovementForm({
  branchPath,
  sessionId,
  onSaved,
}: {
  branchPath: string;
  sessionId: string;
  onSaved: (session: CashSessionDetail) => void;
}) {
  const [type, setType] = useState<"IN" | "OUT">("OUT");
  const [amountText, setAmountText] = useState("");
  const [reason, setReason] = useState("");
  const { run, pending, error } = useAction();
  const amount = parseAmount(amountText);
  const valid = amount !== null && amount > 0 && reason.trim().length >= 3;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) {
      return;
    }
    const ok = await run(async () => {
      onSaved(await api<CashSessionDetail>(`${branchPath}/cash-sessions/${sessionId}/movements`, { method: "POST", body: { type, amount, reason: reason.trim() } }));
    });
    if (ok) {
      setAmountText("");
      setReason("");
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3">
      {error && <Alert tone="error">{error}</Alert>}
      <div role="radiogroup" aria-label="Tipo de movimiento" className="grid grid-cols-2 gap-2">
        {(
          [
            ["OUT", "Salida (retiro, pago)"],
            ["IN", "Entrada (sencillo)"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={type === value}
            onClick={() => setType(value)}
            className={`min-h-11 rounded-lg border px-2 text-sm font-medium ${type === value ? "border-brand bg-brand-soft text-brand" : "border-slate-300 bg-white text-slate-700"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <TextField label="Monto" value={amountText} onChange={(event) => setAmountText(event.target.value)} inputMode="numeric" />
        <TextField label="Motivo" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} hint="Ej.: Retiro a caja fuerte" />
      </div>
      <Button type="submit" variant="secondary" loading={pending} disabled={!valid}>
        Registrar movimiento
      </Button>
    </form>
  );
}

/**
 * Cierre: el efectivo contado y, si no cuadra, un comentario. Quien no ve lo esperado (cierre
 * ciego) se entera de la diferencia al cerrar; si la API pide el comentario, se le indica.
 */
function CloseForm({
  branchPath,
  sessionId,
  expectedCash,
  onClosed,
}: {
  branchPath: string;
  sessionId: string;
  /** Solo con cash.view; null en el cierre ciego. */
  expectedCash: number | null;
  onClosed: (session: CashSessionDetail) => void;
}) {
  const [countedText, setCountedText] = useState("");
  const [leftText, setLeftText] = useState("");
  const [notes, setNotes] = useState("");
  const { run, pending, error } = useAction();
  const counted = parseAmount(countedText);
  const left = leftText.trim() === "" ? null : parseAmount(leftText);
  const leftInvalid = leftText.trim() !== "" && (left === null || (counted !== null && left > counted));
  const preview = expectedCash !== null && counted !== null ? counted - expectedCash : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (counted === null || leftInvalid) {
      return;
    }
    if (!window.confirm("¿Cerrar el turno? Un turno cerrado no se puede reabrir.")) {
      return;
    }
    await run(async () => {
      onClosed(
        await api<CashSessionDetail>(`${branchPath}/cash-sessions/${sessionId}/close`, {
          method: "POST",
          body: {
            countedCash: counted,
            ...(left !== null && { cashLeftInDrawer: left }),
            ...(notes.trim() && { notes: notes.trim() }),
          },
        }),
      );
    });
  }

  return (
    <section aria-labelledby="close-title" className="flex flex-col gap-3 border-t border-slate-200 pt-4">
      <h3 id="close-title" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        Cerrar turno
      </h3>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Efectivo contado"
            value={countedText}
            onChange={(event) => setCountedText(event.target.value)}
            inputMode="numeric"
            hint={preview !== null ? describeDifference(preview, formatMoney) : "Todo el efectivo del cajón."}
          />
          <TextField
            label="Queda en el cajón (opcional)"
            value={leftText}
            onChange={(event) => setLeftText(event.target.value)}
            inputMode="numeric"
            hint="Fondo para el turno siguiente."
            error={leftInvalid ? "No puede quedar más de lo contado" : undefined}
          />
        </div>
        <TextField
          label="Comentario"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          maxLength={500}
          hint="Obligatorio si la caja no cuadra: explica la diferencia."
        />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" loading={pending} disabled={counted === null || leftInvalid}>
          Cerrar turno
        </Button>
      </form>
    </section>
  );
}
