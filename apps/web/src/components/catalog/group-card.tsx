"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MoveButtons } from "@/components/ui/move-buttons";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { ModifierGroup, ModifierOption } from "@/lib/api/types";
import { moveId, parseAmount, selectionRule } from "@/lib/catalog-rules";
import { formatMoney } from "@/lib/format";
import { useAction } from "@/lib/use-action";

/** Un grupo de opciones: su regla, sus opciones y las acciones sobre ambos. */
export function GroupCard({
  organizationId,
  group,
  onChanged,
  onDeleted,
}: {
  organizationId: string;
  group: ModifierGroup;
  /** El grupo actualizado (las acciones sobre opciones devuelven el grupo completo). */
  onChanged: (group: ModifierGroup) => void;
  onDeleted: () => void;
}) {
  const url = `/orgs/${organizationId}/catalog/modifier-groups/${group.id}`;
  const { run, pending, error } = useAction();
  const [editing, setEditing] = useState(false);
  const [editingOptionId, setEditingOptionId] = useState<string | null>(null);

  async function saveGroup(values: GroupValues) {
    const ok = await run(async () => onChanged(await api<ModifierGroup>(url, { method: "PATCH", body: values })));
    if (ok) {
      setEditing(false);
    }
  }

  async function removeGroup() {
    if (!window.confirm(`¿Borrar el grupo "${group.name}" y sus opciones? Esta acción no se puede deshacer.`)) {
      return;
    }
    if (await run(() => api(url, { method: "DELETE" }))) {
      onDeleted();
    }
  }

  async function addOption(values: OptionValues): Promise<boolean> {
    return run(async () => onChanged(await api<ModifierGroup>(`${url}/options`, { method: "POST", body: values })));
  }

  async function updateOption(option: ModifierOption, values: Partial<OptionValues> & { isActive?: boolean }) {
    const ok = await run(async () => onChanged(await api<ModifierGroup>(`${url}/options/${option.id}`, { method: "PATCH", body: values })));
    if (ok) {
      setEditingOptionId(null);
    }
  }

  async function removeOption(option: ModifierOption) {
    if (!window.confirm(`¿Borrar la opción "${option.name}"?`)) {
      return;
    }
    await run(async () => onChanged(await api<ModifierGroup>(`${url}/options/${option.id}`, { method: "DELETE" })));
  }

  async function moveOption(optionId: string, direction: -1 | 1) {
    const ids = moveId(
      group.options.map((option) => option.id),
      optionId,
      direction,
    );
    await run(async () => onChanged(await api<ModifierGroup>(`${url}/options/order`, { method: "PUT", body: { ids } })));
  }

  return (
    <Card className="flex flex-col gap-4 p-4">
      {editing ? (
        <GroupForm initial={group} submitLabel="Guardar" pending={pending} onSubmit={saveGroup} onCancel={() => setEditing(false)} />
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{group.name}</h2>
            <p className="text-sm text-slate-600">
              {selectionRule(group.minSelect, group.maxSelect)} · usado en {group.productCount}{" "}
              {group.productCount === 1 ? "producto" : "productos"}
            </p>
          </div>
          <div className="flex gap-1">
            <Button variant="ghost" onClick={() => setEditing(true)}>
              Editar
            </Button>
            {group.productCount === 0 && (
              <Button variant="ghost" onClick={removeGroup} disabled={pending}>
                Borrar
              </Button>
            )}
          </div>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}

      {group.options.length === 0 ? (
        <p className="text-sm text-slate-600">Este grupo aún no tiene opciones.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {group.options.map((option, position) => (
            <li key={option.id} className="py-2">
              {editingOptionId === option.id ? (
                <OptionForm
                  initial={option}
                  submitLabel="Guardar"
                  pending={pending}
                  onSubmit={async (values) => {
                    await updateOption(option, values);
                    return true;
                  }}
                  onCancel={() => setEditingOptionId(null)}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 text-sm text-slate-900">
                    {option.name}{" "}
                    <span className="text-slate-500">{option.priceDelta > 0 ? `+${formatMoney(option.priceDelta)}` : "sin costo"}</span>{" "}
                    {!option.isActive && <Badge>Archivada</Badge>}
                  </p>
                  <MoveButtons
                    label={option.name}
                    onMove={(direction) => void moveOption(option.id, direction)}
                    isFirst={position === 0}
                    isLast={position === group.options.length - 1}
                    disabled={pending}
                  />
                  <Button variant="ghost" onClick={() => setEditingOptionId(option.id)}>
                    Editar
                  </Button>
                  <Button variant="ghost" disabled={pending} onClick={() => void updateOption(option, { isActive: !option.isActive })}>
                    {option.isActive ? "Archivar" : "Reactivar"}
                  </Button>
                  <Button variant="ghost" disabled={pending} onClick={() => void removeOption(option)}>
                    Borrar
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="border-t border-slate-100 pt-4">
        <OptionForm submitLabel="Agregar opción" pending={pending} onSubmit={addOption} />
      </div>
    </Card>
  );
}

export type GroupValues = { name: string; minSelect: number; maxSelect: number };

/** Formulario de grupo: nombre y cuántas opciones se eligen (mínimo y máximo). */
export function GroupForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: GroupValues;
  submitLabel: string;
  pending: boolean;
  onSubmit: (values: GroupValues) => Promise<void> | void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [minSelect, setMinSelect] = useState(String(initial?.minSelect ?? 0));
  const [maxSelect, setMaxSelect] = useState(String(initial?.maxSelect ?? 1));
  const min = Number(minSelect);
  const max = Number(maxSelect);
  const valid = name.trim() !== "" && Number.isInteger(min) && Number.isInteger(max) && min >= 0 && max >= 1 && min <= max;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid) {
      void onSubmit({ name, minSelect: min, maxSelect: max });
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <TextField label="Nombre del grupo" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required hint='Por ejemplo "Tamaño", "Agregados" o "Salsas".' />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Mínimo a elegir" type="number" min={0} max={50} value={minSelect} onChange={(event) => setMinSelect(event.target.value)} hint="0 = opcional" />
        <TextField label="Máximo a elegir" type="number" min={1} max={50} value={maxSelect} onChange={(event) => setMaxSelect(event.target.value)} />
      </div>
      {valid && <p className="text-sm text-slate-600">Regla: {selectionRule(min, max)}</p>}
      {!valid && min > max && <p className="text-sm text-red-600">El mínimo no puede superar al máximo.</p>}
      <div className="flex gap-2">
        <Button type="submit" loading={pending} disabled={!valid}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}

type OptionValues = { name: string; priceDelta: number };

/** Formulario de opción: nombre y cuánto suma al precio. */
function OptionForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: OptionValues;
  submitLabel: string;
  pending: boolean;
  onSubmit: (values: OptionValues) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [deltaText, setDeltaText] = useState(initial ? String(initial.priceDelta) : "0");
  const priceDelta = parseAmount(deltaText);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (priceDelta === null) {
      return;
    }
    if ((await onSubmit({ name, priceDelta })) && !initial) {
      setName("");
      setDeltaText("0");
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <div className="min-w-40 flex-1">
        <TextField label="Opción" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
      </div>
      <div className="w-36">
        <TextField
          label="Suma al precio"
          value={deltaText}
          onChange={(event) => setDeltaText(event.target.value)}
          inputMode="numeric"
          error={priceDelta === null ? "Solo pesos, sin decimales" : undefined}
        />
      </div>
      <Button type="submit" variant="secondary" loading={pending} disabled={name.trim() === "" || priceDelta === null}>
        {submitLabel}
      </Button>
      {onCancel && (
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      )}
    </form>
  );
}
