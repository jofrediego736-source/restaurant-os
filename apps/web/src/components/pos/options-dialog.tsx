"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { selectionRule } from "@/lib/catalog-rules";
import { formatMoney } from "@/lib/format";
import { firstInvalidGroup, toggleOption } from "@/lib/option-selection";
import type { SellableProduct } from "./types";

/** Elegir las opciones de un producto, con las reglas de cada grupo y sin opciones agotadas. */
export function OptionsDialog({
  product,
  onClose,
  onAdd,
}: {
  product: SellableProduct;
  onClose: () => void;
  onAdd: (optionIds: string[], optionNames: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const groups = product.groups.map((group) => ({ ...group, optionIds: group.options.map((option) => option.id) }));
  const invalid = firstInvalidGroup(groups, selected);
  const extra = product.groups
    .flatMap((group) => group.options)
    .filter((option) => selected.includes(option.id))
    .reduce((sum, option) => sum + option.priceDelta, 0);

  function add() {
    if (invalid) {
      setShowErrors(true);
      return;
    }
    // Las opciones van en el orden del menú (grupo y opción), como las guarda la API.
    const chosen = product.groups.flatMap((group) => group.options).filter((option) => selected.includes(option.id));
    onAdd(
      chosen.map((option) => option.id),
      chosen.map((option) => option.name),
    );
  }

  return (
    <Dialog title={product.name} onClose={onClose}>
      <div className="flex flex-col gap-5">
        {product.groups.map((group, index) => {
          const groupWithIds = groups[index];
          const count = selected.filter((id) => groupWithIds.optionIds.includes(id)).length;
          const missing = showErrors && invalid?.id === group.id;
          return (
            <fieldset key={group.id} className="flex flex-col gap-2">
              <legend className="mb-1 flex w-full items-baseline justify-between gap-2">
                <span className="font-semibold text-slate-900">{group.name}</span>
                <span className={`text-xs ${missing ? "font-semibold text-red-600" : "text-slate-500"}`}>
                  {selectionRule(group.minSelect, group.maxSelect)}
                  {group.maxSelect > 1 && ` · ${count}/${group.maxSelect}`}
                </span>
              </legend>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
                {group.options.map((option) => {
                  const checked = selected.includes(option.id);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role={group.maxSelect === 1 ? "radio" : "checkbox"}
                      aria-checked={checked}
                      disabled={!option.isAvailable}
                      onClick={() => setSelected((current) => toggleOption(current, groupWithIds, option.id))}
                      className={`flex min-h-12 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left text-sm ${checked ? "border-brand bg-brand-soft font-semibold text-brand" : "border-slate-300 bg-white text-slate-800"} disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      <span>{option.name}</span>
                      <span className="text-xs font-normal text-slate-500">
                        {!option.isAvailable ? "Agotada" : option.priceDelta > 0 ? `+${formatMoney(option.priceDelta)}` : "Sin costo"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
        {showErrors && invalid && <Alert tone="error">En &quot;{invalid.name}&quot;: {selectionRule(invalid.minSelect, invalid.maxSelect).toLowerCase()}.</Alert>}
        <Button onClick={add} className="w-full">
          Agregar · {formatMoney(product.price + extra)}
        </Button>
      </div>
    </Dialog>
  );
}
