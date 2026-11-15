"use client";

import { useState, type FormEvent } from "react";
import { useSession } from "@/components/panel/session-provider";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { CashSessionSummary, MyOrganization, PayableOrder, PaymentMethod } from "@/lib/api/types";
import { parseAmount } from "@/lib/catalog-rules";
import { formatMoney } from "@/lib/format";
import { changeDue, paymentProblem, suggestedSession } from "@/lib/payment";
import { canAny } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";

/**
 * Cobrar un pedido, total o en partes. El efectivo exige un turno de caja abierto de la sucursal;
 * quien no puede ver los turnos (sin cash.operate ni cash.view) solo cobra con medios que no van
 * al cajón. Cada pago lleva su Idempotency-Key: un reintento no cobra dos veces.
 */
export function PaymentDialog({
  organization,
  branchId,
  order: initialOrder,
  onClose,
  onPaid,
}: {
  organization: MyOrganization;
  branchId: string;
  order: PayableOrder;
  onClose: () => void;
  /** El pedido después de cada pago (para actualizar la pantalla que abrió la ventana). */
  onPaid: (order: PayableOrder) => void;
}) {
  const { me } = useSession();
  const orgPath = `/orgs/${organization.id}`;
  const canUseCash = canAny(organization, ["cash.operate", "cash.view"]);
  const methods = useApiData<PaymentMethod[]>(`${orgPath}/payment-methods`);
  const sessions = useApiData<{ items: CashSessionSummary[] }>(
    canUseCash ? `${orgPath}/branches/${branchId}/cash-sessions?status=OPEN&limit=100` : null,
  );
  const [order, setOrder] = useState(initialOrder);
  const balance = order.total - order.paidAmount;

  const [methodId, setMethodId] = useState<string | null>(null);
  const [amountText, setAmountText] = useState(String(balance));
  const [tipText, setTipText] = useState("0");
  const [tenderedText, setTenderedText] = useState("");
  const [reference, setReference] = useState("");
  const [chosenSessionId, setChosenSessionId] = useState<string | null>(null);
  const [paymentKey, setPaymentKey] = useState(() => crypto.randomUUID());
  const [showProblem, setShowProblem] = useState(false);
  const { run, pending, error } = useAction();

  const activeMethods = (methods.data ?? []).filter((method) => method.isActive && (canUseCash || method.kind !== "CASH"));
  const method = activeMethods.find((item) => item.id === methodId);
  const openSessions = sessions.data?.items ?? [];
  const sessionId = chosenSessionId ?? suggestedSession(openSessions, me.id);
  const amount = parseAmount(amountText);
  const tip = tipText.trim() === "" ? 0 : parseAmount(tipText);
  const tendered = tenderedText.trim() === "" ? null : parseAmount(tenderedText);
  const problem = paymentProblem({ method, amount, tip, tendered, reference, sessionId: method?.kind === "CASH" ? sessionId : null, balance });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (problem || !method || amount === null || tip === null) {
      setShowProblem(true);
      return;
    }
    const body = {
      paymentMethodId: method.id,
      amount,
      tipAmount: tip,
      ...(method.kind === "CASH" && tendered !== null && { cashTendered: tendered }),
      ...(reference.trim() !== "" && { reference: reference.trim() }),
      ...(method.kind === "CASH" && sessionId && { cashSessionId: sessionId }),
    };
    await run(async () => {
      const updated = await api<PayableOrder>(`${orgPath}/branches/${branchId}/orders/${order.id}/payments`, {
        method: "POST",
        body,
        headers: { "Idempotency-Key": paymentKey },
      });
      const next = { id: updated.id, number: updated.number, total: updated.total, paidAmount: updated.paidAmount };
      setOrder(next);
      onPaid(next);
      // Listo para el siguiente pago parcial, con una clave nueva.
      setPaymentKey(crypto.randomUUID());
      setAmountText(String(next.total - next.paidAmount));
      setTipText("0");
      setTenderedText("");
      setReference("");
      setShowProblem(false);
    });
  }

  const paidInFull = balance <= 0;

  return (
    <Dialog title={`Cobrar pedido #${order.number}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <dl className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center">
          <div>
            <dt className="text-xs text-slate-500">Total</dt>
            <dd className="font-semibold">{formatMoney(order.total)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Pagado</dt>
            <dd className="font-semibold">{formatMoney(order.paidAmount)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Falta</dt>
            <dd className="font-bold text-brand" aria-live="polite">
              {formatMoney(Math.max(0, balance))}
            </dd>
          </div>
        </dl>

        {paidInFull ? (
          <>
            <Alert tone="success">El pedido #{order.number} está pagado.</Alert>
            <Button onClick={onClose} className="w-full">
              Listo
            </Button>
          </>
        ) : methods.loading || sessions.loading ? (
          <Spinner label="Cargando medios de pago…" />
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
            {(methods.error ?? sessions.error) && <Alert tone="error">{methods.error ?? sessions.error}</Alert>}
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-800">Medio de pago</legend>
              <div role="radiogroup" className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
                {activeMethods.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={item.id === methodId}
                    onClick={() => setMethodId(item.id)}
                    className={`min-h-12 rounded-lg border px-3 text-sm font-medium ${item.id === methodId ? "border-brand bg-brand-soft text-brand" : "border-slate-300 bg-white text-slate-800"}`}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
              {!canUseCash && <p className="mt-2 text-xs text-slate-500">El efectivo solo lo cobra quien opera una caja.</p>}
            </fieldset>

            {method?.kind === "CASH" && openSessions.length === 0 && (
              <Alert tone="error">No hay un turno de caja abierto en esta sucursal. Abre uno en Caja para cobrar en efectivo.</Alert>
            )}
            {method?.kind === "CASH" && openSessions.length > 1 && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="payment-session" className="text-sm font-medium text-slate-800">
                  Caja
                </label>
                <select
                  id="payment-session"
                  value={sessionId ?? ""}
                  onChange={(event) => setChosenSessionId(event.target.value || null)}
                  className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base"
                >
                  <option value="">Elige la caja</option>
                  {openSessions.map((session) => (
                    <option key={session.id} value={session.id}>
                      {session.register.name} · {session.openedBy?.name ?? "—"}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label="Monto" value={amountText} onChange={(event) => setAmountText(event.target.value)} inputMode="numeric" hint="Puedes cobrar una parte." />
              <TextField label="Propina (opcional)" value={tipText} onChange={(event) => setTipText(event.target.value)} inputMode="numeric" hint="La que marca el comprobante." />
            </div>
            {method?.kind === "CASH" && (
              <TextField
                label="Efectivo recibido (opcional)"
                value={tenderedText}
                onChange={(event) => setTenderedText(event.target.value)}
                inputMode="numeric"
                hint={
                  tendered !== null && amount !== null && tip !== null && tendered >= amount + tip
                    ? `Vuelto: ${formatMoney(changeDue(tendered, amount, tip))}`
                    : "Para calcular el vuelto."
                }
              />
            )}
            {method?.requiresReference && (
              <TextField label="Número de operación" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={100} required />
            )}

            {showProblem && problem && <Alert tone="error">{problem}</Alert>}
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" loading={pending} className="min-h-14 w-full text-base">
              Registrar pago{amount !== null && amount > 0 ? ` · ${formatMoney(amount)}` : ""}
            </Button>
          </form>
        )}
      </div>
    </Dialog>
  );
}
