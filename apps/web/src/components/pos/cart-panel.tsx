"use client";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import type { OrderQuote } from "@/lib/api/types";
import { MAX_QUANTITY, type CartLine } from "@/lib/cart";
import { formatMoney } from "@/lib/format";

export type OrderDetails = {
  type: "DINE_IN" | "TAKEAWAY";
  tableLabel: string;
  contactName: string;
  contactPhone: string;
  notes: string;
};

/**
 * Pedido en curso: líneas (cantidad, nota, quitar), datos del pedido y confirmación. Los montos
 * vienen de la cotización del servidor; mientras llega, se indica que se está calculando.
 */
export function CartPanel({
  lines,
  quote,
  quoteError,
  details,
  onDetailsChange,
  onQuantity,
  onNotes,
  onRemove,
  onConfirm,
  confirming,
  confirmError,
}: {
  lines: CartLine[];
  /** Cotización vigente para estas líneas; null mientras se calcula. */
  quote: OrderQuote | null;
  quoteError: string | null;
  details: OrderDetails;
  onDetailsChange: (details: OrderDetails) => void;
  onQuantity: (key: string, quantity: number) => void;
  onNotes: (key: string, notes: string) => void;
  onRemove: (key: string) => void;
  onConfirm: () => void;
  confirming: boolean;
  confirmError: string | null;
}) {
  const stepper =
    "inline-flex size-11 items-center justify-center rounded-lg border border-slate-300 bg-white text-lg font-semibold text-slate-800 disabled:opacity-40";

  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label="Tipo de pedido" className="grid grid-cols-2 gap-2">
        {(
          [
            ["DINE_IN", "En el local"],
            ["TAKEAWAY", "Para llevar"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={details.type === value}
            onClick={() => onDetailsChange({ ...details, type: value })}
            className={`min-h-11 rounded-lg border text-sm font-semibold ${details.type === value ? "border-brand bg-brand-soft text-brand" : "border-slate-300 bg-white text-slate-700"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {details.type === "DINE_IN" ? (
        <TextField label="Mesa (opcional)" value={details.tableLabel} maxLength={30} onChange={(event) => onDetailsChange({ ...details, tableLabel: event.target.value })} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <TextField label="Nombre (opcional)" value={details.contactName} maxLength={120} onChange={(event) => onDetailsChange({ ...details, contactName: event.target.value })} />
          <TextField
            label="Teléfono (opcional)"
            value={details.contactPhone}
            type="tel"
            maxLength={20}
            onChange={(event) => onDetailsChange({ ...details, contactPhone: event.target.value })}
          />
        </div>
      )}

      {lines.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Toca un producto para agregarlo.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-slate-100">
          {lines.map((line, index) => (
            <li key={line.key} className="flex flex-col gap-2 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{line.name}</p>
                  {line.optionNames.length > 0 && <p className="text-xs text-slate-500">{line.optionNames.join(", ")}</p>}
                </div>
                <p className="shrink-0 text-sm font-medium text-slate-900">{quote ? formatMoney(quote.items[index]?.lineTotal ?? 0) : "…"}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={stepper} aria-label={`Quitar una unidad de ${line.name}`} disabled={line.quantity <= 1} onClick={() => onQuantity(line.key, line.quantity - 1)}>
                  −
                </button>
                <span className="w-8 text-center font-semibold" aria-label={`Cantidad: ${line.quantity}`}>
                  {line.quantity}
                </span>
                <button
                  type="button"
                  className={stepper}
                  aria-label={`Agregar una unidad de ${line.name}`}
                  disabled={line.quantity >= MAX_QUANTITY}
                  onClick={() => onQuantity(line.key, line.quantity + 1)}
                >
                  +
                </button>
                <input
                  value={line.notes}
                  onChange={(event) => onNotes(line.key, event.target.value)}
                  maxLength={200}
                  placeholder="Nota (sin sésamo…)"
                  aria-label={`Nota de ${line.name}`}
                  className="min-h-11 min-w-32 flex-1 rounded-lg border border-slate-300 px-3 text-sm"
                />
                <Button variant="ghost" onClick={() => onRemove(line.key)} aria-label={`Quitar ${line.name} del pedido`}>
                  Quitar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {lines.length > 0 && (
        <TextField label="Nota del pedido (opcional)" value={details.notes} maxLength={500} onChange={(event) => onDetailsChange({ ...details, notes: event.target.value })} />
      )}
      {quoteError && <Alert tone="error">{quoteError}</Alert>}
      {confirmError && <Alert tone="error">{confirmError}</Alert>}
      <div className="flex items-center justify-between border-t border-slate-200 pt-4">
        <span className="text-sm font-medium text-slate-600">Total</span>
        <span className="text-2xl font-bold text-slate-900" aria-live="polite">
          {lines.length === 0 ? formatMoney(0) : quote ? formatMoney(quote.total) : "Calculando…"}
        </span>
      </div>
      <Button onClick={onConfirm} loading={confirming} disabled={lines.length === 0 || !quote || quoteError !== null} className="min-h-14 w-full text-base">
        Confirmar pedido
      </Button>
    </div>
  );
}
