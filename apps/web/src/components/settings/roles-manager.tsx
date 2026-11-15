"use client";

import { useState, type FormEvent } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { MyOrganization, PermissionInfo, Role } from "@/lib/api/types";
import { groupPermissions } from "@/lib/permission-groups";
import { can } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";

/**
 * Roles del local (roles.manage). El Dueño es de sistema: tiene todos los permisos y no se edita.
 * Nadie otorga permisos que no tiene: esas casillas aparecen deshabilitadas (y la API lo exige).
 */
export function RolesManager() {
  const organization = useCurrentOrganization();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const roles = useApiData<Role[]>(orgPath && `${orgPath}/roles`);
  const catalog = useApiData<PermissionInfo[]>(orgPath && `${orgPath}/permissions`);
  const [editing, setEditing] = useState<Role | "new" | null>(null);
  const remove = useAction();

  if (!organization || !orgPath) {
    return null;
  }
  const loadError = roles.error ?? catalog.error;
  if (loadError) {
    return <Alert tone="error">{loadError}</Alert>;
  }
  if (!roles.data || !catalog.data) {
    return <Spinner label="Cargando roles…" />;
  }
  const permissionCatalog = catalog.data;

  async function deleteRole(role: Role) {
    if (!window.confirm(`¿Eliminar el rol ${role.name}?`)) {
      return;
    }
    if (await remove.run(() => api(`${orgPath}/roles/${role.id}`, { method: "DELETE" }))) {
      roles.reload();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-slate-600">Cada rol define qué puede hacer quien lo tiene. Ajusta los existentes o crea los tuyos.</p>
        <Button onClick={() => setEditing("new")}>Nuevo rol</Button>
      </div>
      {remove.error && <Alert tone="error">{remove.error}</Alert>}
      <ul className="grid gap-3 md:grid-cols-2">
        {roles.data.map((role) => (
          <li key={role.id}>
            <Card className="flex h-full flex-col gap-2 p-4">
              <p className="font-semibold text-slate-900">
                {role.name} {role.isSystem && <Badge>Todos los permisos</Badge>}
              </p>
              {role.description && <p className="text-sm text-slate-600">{role.description}</p>}
              <p className="text-sm text-slate-600">
                {role.isSystem ? "No se puede modificar." : `${role.permissions.length} ${role.permissions.length === 1 ? "permiso" : "permisos"}`}
              </p>
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                <Button variant="secondary" onClick={() => setEditing(role)}>
                  {role.isSystem ? "Ver" : "Editar"}
                </Button>
                {!role.isSystem && (
                  <Button variant="ghost" disabled={remove.pending} onClick={() => void deleteRole(role)}>
                    Eliminar
                  </Button>
                )}
              </div>
            </Card>
          </li>
        ))}
      </ul>
      {editing && (
        <RoleForm
          orgPath={orgPath}
          organization={organization}
          role={editing === "new" ? null : editing}
          catalog={permissionCatalog}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            roles.reload();
          }}
        />
      )}
    </div>
  );
}

function RoleForm({
  orgPath,
  organization,
  role,
  catalog,
  onClose,
  onSaved,
}: {
  orgPath: string;
  organization: MyOrganization;
  role: Role | null;
  catalog: PermissionInfo[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const readOnly = role?.isSystem ?? false;
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [selected, setSelected] = useState<string[]>(role?.permissions ?? []);
  const { run, pending, error } = useAction();

  function toggle(key: string, checked: boolean) {
    setSelected((current) => (checked ? [...current, key] : current.filter((item) => item !== key)));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = { name: name.trim(), description: description.trim() || null, permissions: selected };
    const ok = await run(() =>
      role ? api(`${orgPath}/roles/${role.id}`, { method: "PATCH", body }) : api(`${orgPath}/roles`, { method: "POST", body }),
    );
    if (ok) {
      onSaved();
    }
  }

  return (
    <Drawer title={role ? (readOnly ? role.name : `Editar ${role.name}`) : "Nuevo rol"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-5">
        {error && <Alert tone="error">{error}</Alert>}
        {readOnly && <Alert>El rol Dueño tiene todos los permisos, incluidos los que se agreguen en el futuro. No se puede modificar.</Alert>}
        <TextField label="Nombre" value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required disabled={readOnly} autoFocus={!readOnly} />
        <TextField label="Descripción (opcional)" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={255} disabled={readOnly} />
        {groupPermissions(catalog).map((group) => (
          <fieldset key={group.label} className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-500">{group.label}</legend>
            {group.permissions.map((permission) => {
              const allowed = can(organization, permission.key);
              return (
                <label key={permission.key} className={`flex min-h-11 items-start gap-3 py-1 text-sm ${allowed && !readOnly ? "" : "text-slate-500"}`}>
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5 shrink-0"
                    checked={readOnly || selected.includes(permission.key)}
                    disabled={readOnly || !allowed}
                    onChange={(event) => toggle(permission.key, event.target.checked)}
                  />
                  <span>
                    {permission.description}
                    {!allowed && !readOnly && <span className="block text-xs">No puedes otorgarlo: tú no lo tienes.</span>}
                  </span>
                </label>
              );
            })}
          </fieldset>
        ))}
        {!readOnly && (
          <div className="flex gap-2">
            <Button type="submit" loading={pending} disabled={name.trim() === ""}>
              {role ? "Guardar" : "Crear rol"}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        )}
      </form>
    </Drawer>
  );
}
