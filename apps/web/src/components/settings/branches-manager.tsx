"use client";

import { useState, type FormEvent } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { Branch } from "@/lib/api/types";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";

/**
 * Sucursales del local (branches.manage): crear, editar datos, pausar o reanudar los pedidos y
 * archivar o reactivar. Una sucursal nueva parte con "Caja 1" (la crea la API).
 */
export function BranchesManager() {
  const organization = useCurrentOrganization();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const branches = useApiData<Branch[]>(orgPath && `${orgPath}/branches`);
  const [editing, setEditing] = useState<Branch | "new" | null>(null);
  const toggle = useAction();

  if (!organization || !orgPath) {
    return null;
  }
  if (branches.error) {
    return <Alert tone="error">{branches.error}</Alert>;
  }
  if (!branches.data) {
    return <Spinner label="Cargando sucursales…" />;
  }

  async function patch(branch: Branch, body: Partial<Pick<Branch, "isActive" | "acceptingOrders">>) {
    if (await toggle.run(() => api(`${orgPath}/branches/${branch.id}`, { method: "PATCH", body }))) {
      branches.reload();
    }
  }

  const sorted = [...branches.data].sort((a, b) => Number(b.isActive) - Number(a.isActive));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">Cada sucursal tiene sus cajas, precios propios y pedidos.</p>
        <Button onClick={() => setEditing("new")}>Nueva sucursal</Button>
      </div>
      {toggle.error && <Alert tone="error">{toggle.error}</Alert>}
      <ul className="grid gap-3 md:grid-cols-2">
        {sorted.map((branch) => (
          <li key={branch.id}>
            <Card className="flex h-full flex-col gap-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">{branch.name}</p>
                  <p className="text-sm text-slate-600">
                    {[branch.addressLine, branch.commune, branch.city].filter(Boolean).join(", ") || "Sin dirección"}
                  </p>
                  {branch.phone && <p className="text-sm text-slate-600">{branch.phone}</p>}
                </div>
                {!branch.isActive && <Badge>Archivada</Badge>}
              </div>
              {branch.isActive && (
                <Switch
                  checked={branch.acceptingOrders}
                  onChange={(value) => void patch(branch, { acceptingOrders: value })}
                  label={`Recepción de pedidos en ${branch.name}`}
                  onText="Recibiendo pedidos"
                  offText="Pedidos en pausa"
                  disabled={toggle.pending}
                />
              )}
              <div className="mt-auto flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setEditing(branch)}>
                  Editar
                </Button>
                <Button
                  variant="ghost"
                  disabled={toggle.pending}
                  onClick={() => {
                    if (branch.isActive && !window.confirm(`¿Archivar ${branch.name}? Dejará de aparecer para vender y en caja.`)) {
                      return;
                    }
                    void patch(branch, { isActive: !branch.isActive });
                  }}
                >
                  {branch.isActive ? "Archivar" : "Reactivar"}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      {editing && (
        <BranchForm
          orgPath={orgPath}
          branch={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            branches.reload();
          }}
        />
      )}
    </div>
  );
}

function BranchForm({
  orgPath,
  branch,
  onClose,
  onSaved,
}: {
  orgPath: string;
  branch: Branch | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(branch?.name ?? "");
  const [addressLine, setAddressLine] = useState(branch?.addressLine ?? "");
  const [commune, setCommune] = useState(branch?.commune ?? "");
  const [city, setCity] = useState(branch?.city ?? "");
  const [phone, setPhone] = useState(branch?.phone ?? "");
  const { run, pending, error } = useAction();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Los campos vacíos se guardan como "sin dato" (null).
    const text = (value: string) => value.trim() || null;
    const body = { name: name.trim(), addressLine: text(addressLine), commune: text(commune), city: text(city), phone: text(phone) };
    const ok = await run(() =>
      branch ? api(`${orgPath}/branches/${branch.id}`, { method: "PATCH", body }) : api(`${orgPath}/branches`, { method: "POST", body }),
    );
    if (ok) {
      onSaved();
    }
  }

  return (
    <Drawer title={branch ? `Editar ${branch.name}` : "Nueva sucursal"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Nombre" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required autoFocus />
        <TextField label="Dirección" value={addressLine} onChange={(event) => setAddressLine(event.target.value)} maxLength={200} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Comuna" value={commune} onChange={(event) => setCommune(event.target.value)} maxLength={80} />
          <TextField label="Ciudad" value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} />
        </div>
        <TextField
          label="Teléfono"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          inputMode="tel"
          maxLength={20}
          hint="Por ejemplo +56 9 1234 5678"
        />
        {!branch && <p className="text-sm text-slate-600">La sucursal parte con una caja, &quot;Caja 1&quot;; en Caja puedes renombrarla y agregar otras.</p>}
        <div className="flex gap-2">
          <Button type="submit" loading={pending} disabled={name.trim() === ""}>
            {branch ? "Guardar" : "Crear sucursal"}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
