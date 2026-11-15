"use client";

import { useState, type FormEvent } from "react";
import { PaymentDialog } from "@/components/payments/payment-dialog";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { MyOrganization, OrderDetail } from "@/lib/api/types";
import { formatDateTime } from "@/lib/date";
import { formatMoney } from "@/lib/format";
import { canBeCancelled, nextStep, STATUS_LABEL, TYPE_LABEL } from "@/lib/orders";
import { can } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";
import { PaymentBadge, StatusBadge } from "./order-badges";

/**
 * Detalle de un pedido: productos, pagos e historial, con las acciones que permite su estado y
 * los permisos de la persona. Cada acción devuelve el pedido actualizado desde la API.
 */
export function OrderDetailDrawer({
  organization,
  branchId,
  orderId,
  onClose,
  onChanged,
}: {
  organization: MyOrganization;
  branchId: string;
  orderId: string;
  onClose: () => void;
  /** El pedido cambió: la lista debe recargarse. */
  onChanged: () => void;
}) {
  const orderPath = `/orgs/${organization.id}/branches/${branchId}/orders/${orderId}`;
  const order = useApiData<OrderDetail>(orderPath);
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const advance = useAction();

  function applied(updated: OrderDetail) {
    order.setData(updated);
    onChanged();
  }

  const data = order.data;
  const step = data ? nextStep(data.status) : null;

  return (
    // Con la ventana de cobro abierta, Escape solo cierra esa ventana.
    <Drawer title={data ? `Pedido #${data.number}` : "Pedido"} onClose={paying ? () => {} : onClose}>
      {order.error && <Alert tone="error">{order.error}</Alert>}
      {!data && !order.error && <Spinner label="Cargando el pedido…" />}
      {data && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={data.status} />
              <PaymentBadge status={data.paymentStatus} />
            </div>
            <p className="text-sm text-slate-600">
              {TYPE_LABEL[data.type]}
              {data.tableLabel && ` · Mesa ${data.tableLabel}`} · {formatDateTime(data.createdAt)}
              {data.createdBy && ` · tomado por ${data.createdBy.name}`}
            </p>
            {(data.contactName || data.contactPhone) && (
              <p className="text-sm text-slate-600">
                Contacto: {[data.contactName, data.contactPhone].filter(Boolean).join(" · ")}
              </p>
            )}
            {data.notes && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Nota: {data.notes}</p>}
          </div>

          <section aria-labelledby="order-items" className="flex flex-col gap-2">
            <h3 id="order-items" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Productos
            </h3>
            <ul className="divide-y divide-slate-100">
              {data.items.map((item) => (
                <li key={item.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span>
                    <span className="font-medium text-slate-900">
                      {item.quantity} × {item.productName}
                    </span>
                    {item.modifiers.length > 0 && (
                      <span className="block text-slate-600">{item.modifiers.map((modifier) => modifier.optionName).join(", ")}</span>
                    )}
                    {item.notes && <span className="block text-amber-800">Nota: {item.notes}</span>}
                  </span>
                  <span className="shrink-0 font-medium">{formatMoney(item.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="flex flex-col gap-1 border-t border-slate-200 pt-2 text-sm">
              <div className="flex justify-between font-semibold text-slate-900">
                <dt>Total</dt>
                <dd>{formatMoney(data.total)}</dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Pagado</dt>
                <dd>{formatMoney(data.paidAmount)}</dd>
              </div>
              {data.balance > 0 && (
                <div className="flex justify-between font-semibold text-amber-800">
                  <dt>Por pagar</dt>
                  <dd>{formatMoney(data.balance)}</dd>
                </div>
              )}
            </dl>
          </section>

          {advance.error && <Alert tone="error">{advance.error}</Alert>}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {data.balance > 0 && data.status !== "CANCELLED" && can(organization, "payments.create") && (
              <Button onClick={() => setPaying(true)}>Cobrar {formatMoney(data.balance)}</Button>
            )}
            {step && can(organization, "orders.update_status") && (
              <Button
                variant="secondary"
                loading={advance.pending}
                onClick={() =>
                  void advance.run(async () => applied(await api<OrderDetail>(`${orderPath}/status`, { method: "POST", body: { status: step.status } })))
                }
              >
                {step.action}
              </Button>
            )}
            {canBeCancelled(data.status) && can(organization, "orders.cancel") && !cancelling && (
              <Button variant="ghost" onClick={() => setCancelling(true)}>
                Cancelar pedido
              </Button>
            )}
          </div>
          {cancelling && (
            <ReasonForm
              label="Motivo de la cancelación"
              submitLabel="Cancelar pedido"
              confirmText={`¿Cancelar el pedido #${data.number}? No se puede deshacer.`}
              onCancel={() => setCancelling(false)}
              onSubmit={async (reason) => {
                applied(await api<OrderDetail>(`${orderPath}/cancel`, { method: "POST", body: { reason } }));
                setCancelling(false);
              }}
            />
          )}

          <Payments order={data} orderPath={orderPath} canVoid={can(organization, "payments.void")} onVoided={applied} />

          <section aria-labelledby="order-history" className="flex flex-col gap-2">
            <h3 id="order-history" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Historial
            </h3>
            <ol className="flex flex-col gap-1 text-sm">
              {data.history.map((change, index) => (
                <li key={index} className="text-slate-700">
                  <span className="font-medium">{STATUS_LABEL[change.toStatus]}</span>
                  <span className="text-slate-500">
                    {" "}
                    · {formatDateTime(change.createdAt)}
                    {change.changedBy && ` · ${change.changedBy.name}`}
                  </span>
                  {change.reason && <span className="block text-slate-600">Motivo: {change.reason}</span>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}

      {paying && data && (
        <PaymentDialog
          organization={organization}
          branchId={branchId}
          order={data}
          onClose={() => {
            setPaying(false);
            // Trae los pagos registrados en la ventana (con método, vuelto y quién cobró).
            order.reload();
            onChanged();
          }}
          onPaid={() => onChanged()}
        />
      )}
    </Drawer>
  );
}

/** Pagos del pedido, incluidos los anulados. Anular exige motivo; la API decide si aún se puede. */
function Payments({
  order,
  orderPath,
  canVoid,
  onVoided,
}: {
  order: OrderDetail;
  orderPath: string;
  canVoid: boolean;
  onVoided: (order: OrderDetail) => void;
}) {
  const [voiding, setVoiding] = useState<string | null>(null);

  return (
    <section aria-labelledby="order-payments" className="flex flex-col gap-2">
      <h3 id="order-payments" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        Pagos
      </h3>
      {order.payments.length === 0 ? (
        <p className="text-sm text-slate-600">Sin pagos.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {order.payments.map((payment) => {
            const voided = payment.voidedAt !== null;
            return (
              <li key={payment.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className={voided ? "text-slate-500 line-through" : "font-medium text-slate-900"}>
                    {payment.method.name} · {formatMoney(payment.amount)}
                    {payment.tipAmount > 0 && ` + ${formatMoney(payment.tipAmount)} propina`}
                  </span>
                  {canVoid && !voided && voiding !== payment.id && (
                    <Button variant="ghost" onClick={() => setVoiding(payment.id)}>
                      Anular
                    </Button>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {formatDateTime(payment.createdAt)}
                  {payment.receivedBy && ` · ${payment.receivedBy.name}`}
                  {payment.reference && ` · Operación ${payment.reference}`}
                  {payment.change !== null && payment.change > 0 && ` · Vuelto ${formatMoney(payment.change)}`}
                </p>
                {voided && (
                  <p className="mt-1 text-xs text-red-700">
                    Anulado {payment.voidedAt && formatDateTime(payment.voidedAt)}
                    {payment.voidedBy && ` por ${payment.voidedBy.name}`}
                    {payment.voidReason && `: ${payment.voidReason}`}
                  </p>
                )}
                {voiding === payment.id && (
                  <div className="mt-2">
                    <ReasonForm
                      label="Motivo de la anulación"
                      submitLabel="Anular pago"
                      confirmText={`¿Anular el pago de ${formatMoney(payment.amount)}? No se puede deshacer.`}
                      onCancel={() => setVoiding(null)}
                      onSubmit={async (reason) => {
                        onVoided(await api<OrderDetail>(`${orderPath}/payments/${payment.id}/void`, { method: "POST", body: { reason } }));
                        setVoiding(null);
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Formulario de motivo (3 a 300 caracteres, como exige la API) con confirmación. */
function ReasonForm({
  label,
  submitLabel,
  confirmText,
  onCancel,
  onSubmit,
}: {
  label: string;
  submitLabel: string;
  confirmText: string;
  onCancel: () => void;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const { run, pending, error } = useAction();
  const valid = reason.trim().length >= 3;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !window.confirm(confirmText)) {
      return;
    }
    await run(() => onSubmit(reason.trim()));
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3">
      {error && <Alert tone="error">{error}</Alert>}
      <TextField label={label} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} autoFocus />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={pending} disabled={!valid}>
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Volver
        </Button>
      </div>
    </form>
  );
}
