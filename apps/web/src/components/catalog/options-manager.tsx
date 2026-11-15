"use client";

import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api/client";
import type { ModifierGroup } from "@/lib/api/types";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";
import { GroupCard, GroupForm, type GroupValues } from "./group-card";

/** Pestaña Opciones: grupos reutilizables (Tamaño, Agregados…) con sus opciones. */
export function OptionsManager() {
  const organization = useCurrentOrganization();
  const base = organization ? `/orgs/${organization.id}/catalog/modifier-groups` : null;
  const groups = useApiData<ModifierGroup[]>(base);
  const create = useAction();

  if (!organization || !base) {
    return null;
  }
  if (groups.error) {
    return <Alert tone="error">{groups.error}</Alert>;
  }
  if (!groups.data) {
    return <Spinner label="Cargando las opciones…" />;
  }
  const list = groups.data;

  async function createGroup(values: GroupValues) {
    const ok = await create.run(async () => {
      await api<ModifierGroup>(base as string, { method: "POST", body: values });
    });
    if (ok) {
      groups.reload();
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="flex flex-col gap-4">
        {list.length === 0 && (
          <Card>
            <p className="text-sm text-slate-700">
              Aún no hay grupos de opciones. Un tamaño es un grupo obligatorio de una opción (mínimo 1, máximo 1); los agregados suelen
              ser opcionales (mínimo 0).
            </p>
          </Card>
        )}
        {list.map((group) => (
          <GroupCard
            key={group.id}
            organizationId={organization.id}
            group={group}
            onChanged={(updated) => groups.setData(list.map((item) => (item.id === updated.id ? updated : item)))}
            onDeleted={() => groups.reload()}
          />
        ))}
      </div>
      <Card className="flex h-fit flex-col gap-3 p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Nuevo grupo</h2>
        {create.error && <Alert tone="error">{create.error}</Alert>}
        <GroupForm key={list.length} submitLabel="Crear grupo" pending={create.pending} onSubmit={createGroup} />
      </Card>
    </div>
  );
}
