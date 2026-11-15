"use client";

import { useState, type FormEvent } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { MoveButtons } from "@/components/ui/move-buttons";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { PaymentMethod, PaymentMethodKind } from "@/lib/api/types";
import { moveId } from "@/lib/catalog-rules";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";

const KIND_LABEL: Record<PaymentMethodKind, string> = {
  CASH: "Efectivo",
  CARD: "Tarjeta",
  TRANSFER: "Transferencia",
  OTHER: "Otro",
};

const KIND_HINT: Record<PaymentMethodKind, string> = {
  CASH: "Entra al cajón: exige un turno de caja abierto y cuenta en el cierre.",
  CARD: "Débito o crédito en cualquier POS (Transbank, Mercado Pago, Getnet, SumUp…).",
  TRANSFER: "Transferencia bancaria.",
  OTHER: "Vales, convenios, apps de delivery u otros.",
};

/**
 * Medios de pago del local (payment_methods.manage), en el orden en que aparecen al cobrar.
 * Un medio ya usado no se borra: se archiva, para no perder el historial de pagos.
 */
export function PaymentMethodsManager() {
  const organization = useCurrentOrganization();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const methods = useApiData<PaymentMethod[]>(orgPath && `${orgPath}/payment-methods`);
  const [editing, setEditing] = useState<PaymentMethod | "new" | null>(null);
  const action = useAction();

  if (!organization || !orgPath) {
    return null;
  }
  if (methods.error) {
    return <Alert tone="error">{methods.error}</Alert>;
  }
  if (!methods.data) {
    return <Spinner label="Cargando medios de pago…" />;
  }
  const list = methods.data;

  async function move(method: PaymentMethod, direction: -1 | 1) {
    const ids = moveId(
      list.map((item) => item.id),
      method.id,
      direction,
    );
    await action.run(async () => methods.setData(await api<PaymentMethod[]>(`${orgPath}/payment-methods/order`, { method: "PUT", body: { ids } })));
  }

  async function setActive(method: PaymentMethod, isActive: boolean) {
    if (await action.run(() => api(`${orgPath}/payment-methods/${method.id}`, { method: "PATCH", body: { isActive } }))) {
      methods.reload();
    }
  }

  async function remove(method: PaymentMethod) {
    if (!window.confirm(`¿Eliminar ${method.name}? Solo se puede si nunca se usó; si no, archívalo.`)) {
      return;
    }
    if (await action.run(() => api(`${orgPath}/payment-methods/${method.id}`, { method: "DELETE" }))) {
      methods.reload();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-slate-600">
          Se muestran al cobrar en este orden. La propina que agrega el POS se anota al cobrar, en cualquier medio.
        </p>
        <Button onClick={() => setEditing("new")}>Nuevo medio de pago</Button>
      </div>
      {action.error && <Alert tone="error">{action.error}</Alert>}
      {list.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-700">Aún no hay medios de pago. Crea al menos uno para poder cobrar.</p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {list.map((method, index) => (
              <li key={method.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 sm:p-4">
                <MoveButtons
                  label={method.name}
                  onMove={(direction) => void move(method, direction)}
                  isFirst={index === 0}
                  isLast={index === list.length - 1}
                  disabled={action.pending}
                />
                <div className="min-w-40 flex-1">
                  <p className={method.isActive ? "font-semibold text-slate-900" : "font-semibold text-slate-500"}>{method.name}</p>
                  <p className="flex flex-wrap gap-1.5 pt-1">
                    <Badge>{KIND_LABEL[method.kind]}</Badge>
                    {method.requiresReference && <Badge>Pide n.º de operación</Badge>}
                  </p>
                </div>
                <Switch
                  checked={method.isActive}
                  onChange={(value) => void setActive(method, value)}
                  label={`${method.name} disponible al cobrar`}
                  onText="Activo"
                  offText="Archivado"
                  disabled={action.pending}
                />
                <div className="flex gap-1">
                  <Button variant="secondary" onClick={() => setEditing(method)}>
                    Editar
                  </Button>
                  <Button variant="ghost" disabled={action.pending} onClick={() => void remove(method)}>
                    Eliminar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {editing && (
        <MethodForm
          orgPath={orgPath}
          method={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            methods.reload();
          }}
        />
      )}
    </div>
  );
}

function MethodForm({
  orgPath,
  method,
  onClose,
  onSaved,
}: {
  orgPath: string;
  method: PaymentMethod | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(method?.name ?? "");
  const [kind, setKind] = useState<PaymentMethodKind>(method?.kind ?? "CARD");
  const [requiresReference, setRequiresReference] = useState(method?.requiresReference ?? false);
  const { run, pending, error } = useAction();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = { name: name.trim(), kind, requiresReference };
    const ok = await run(() =>
      method
        ? api(`${orgPath}/payment-methods/${method.id}`, { method: "PATCH", body })
        : api(`${orgPath}/payment-methods`, { method: "POST", body }),
    );
    if (ok) {
      onSaved();
    }
  }

  return (
    <Drawer title={method ? `Editar ${method.name}` : "Nuevo medio de pago"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField
          label="Nombre"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={60}
          required
          autoFocus
          hint='Como lo reconoce el equipo, p. ej. "Tarjeta (Getnet)" o "Junaeb".'
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-slate-800">Tipo</legend>
          <div role="radiogroup" aria-label="Tipo" className="grid grid-cols-2 gap-2">
            {(Object.keys(KIND_LABEL) as PaymentMethodKind[]).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={kind === value}
                onClick={() => setKind(value)}
                className={`min-h-11 rounded-lg border px-2 text-sm font-medium ${kind === value ? "border-brand bg-brand-soft text-brand" : "border-slate-300 bg-white text-slate-700"}`}
              >
                {KIND_LABEL[value]}
              </button>
            ))}
          </div>
          <p className="text-sm text-slate-600">{KIND_HINT[kind]}</p>
        </fieldset>
        <Switch
          checked={requiresReference}
          onChange={setRequiresReference}
          label="Pedir número de operación al cobrar"
          onText="Pide número de operación"
          offText="No pide número de operación"
        />
        <div className="flex gap-2">
          <Button type="submit" loading={pending} disabled={name.trim() === ""}>
            {method ? "Guardar" : "Crear"}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
