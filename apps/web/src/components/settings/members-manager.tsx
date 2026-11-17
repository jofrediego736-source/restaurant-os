"use client";

import { useState, type FormEvent } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { useSession } from "@/components/panel/session-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { Branch, CreatedInvitation, Invitation, Member, Role } from "@/lib/api/types";
import { formatDateTime } from "@/lib/date";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";
import { BranchAccessField, branchAccessBody, isBranchAccessValid, type BranchAccess } from "./branch-access-field";
import { APP_NAME } from "@/lib/brand";

/**
 * Personal del local (members.manage). La API hace cumplir las reglas: nadie cambia su propio
 * rol, el local conserva al menos un Dueño activo y nadie otorga permisos que no tiene.
 */
export function MembersManager() {
  const organization = useCurrentOrganization();
  const { me } = useSession();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const members = useApiData<Member[]>(orgPath && `${orgPath}/members`);
  const invitations = useApiData<Invitation[]>(orgPath && `${orgPath}/invitations`);
  const roles = useApiData<Role[]>(orgPath && `${orgPath}/roles`);
  const branches = useApiData<Branch[]>(orgPath && `${orgPath}/branches`);
  const [editing, setEditing] = useState<Member | null>(null);
  const [inviting, setInviting] = useState(false);
  const revoke = useAction();

  if (!organization || !orgPath) {
    return null;
  }
  const loadError = members.error ?? invitations.error ?? roles.error ?? branches.error;
  if (loadError) {
    return <Alert tone="error">{loadError}</Alert>;
  }
  if (!members.data || !invitations.data || !roles.data || !branches.data) {
    return <Spinner label="Cargando el personal…" />;
  }
  const branchList = branches.data;
  const roleList = roles.data;
  const branchName = (id: string) => branchList.find((branch) => branch.id === id)?.name ?? "—";

  async function revokeInvitation(invitation: Invitation) {
    if (!window.confirm(`¿Revocar la invitación de ${invitation.email}? El enlace dejará de funcionar.`)) {
      return;
    }
    if (await revoke.run(() => api(`${orgPath}/invitations/${invitation.id}`, { method: "DELETE" }))) {
      invitations.reload();
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">Quién trabaja en el local, con qué rol y en qué sucursales.</p>
        <Button onClick={() => setInviting(true)}>Invitar persona</Button>
      </div>

      <Card className="p-0">
        <ul className="divide-y divide-slate-100">
          {members.data.map((member) => {
            const isMe = member.user.id === me.id;
            return (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">
                    {member.user.name} {isMe && <Badge>Tú</Badge>} {member.status === "SUSPENDED" && <Badge tone="warning">Suspendido</Badge>}
                  </p>
                  <p className="break-all text-sm text-slate-600">{member.user.email}</p>
                  <p className="text-sm text-slate-600">
                    {member.role.name} · {member.allBranches ? "Todas las sucursales" : member.branches.map((branch) => branch.name).join(", ") || "Sin sucursales"}
                  </p>
                </div>
                {!isMe && (
                  <Button variant="secondary" onClick={() => setEditing(member)}>
                    Editar
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <section aria-labelledby="pending-invitations" className="flex flex-col gap-3">
        <h2 id="pending-invitations" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          Invitaciones pendientes
        </h2>
        {revoke.error && <Alert tone="error">{revoke.error}</Alert>}
        {invitations.data.length === 0 ? (
          <p className="text-sm text-slate-600">No hay invitaciones pendientes.</p>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-slate-100">
              {invitations.data.map((invitation) => (
                <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="break-all font-medium text-slate-900">{invitation.email}</p>
                    <p className="text-sm text-slate-600">
                      {invitation.role.name} · {invitation.allBranches ? "Todas las sucursales" : invitation.branchIds.map(branchName).join(", ")}
                    </p>
                    <p className="text-xs text-slate-500">Vence {formatDateTime(invitation.expiresAt)}</p>
                  </div>
                  <Button variant="ghost" disabled={revoke.pending} onClick={() => void revokeInvitation(invitation)}>
                    Revocar
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      {editing && (
        <MemberForm
          orgPath={orgPath}
          member={editing}
          roles={roleList}
          branches={branchList}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            members.reload();
          }}
        />
      )}
      {inviting && (
        <InviteForm
          orgPath={orgPath}
          roles={roleList}
          branches={branchList}
          onClose={() => {
            setInviting(false);
            invitations.reload();
          }}
        />
      )}
    </div>
  );
}

function RoleSelect({ roles, value, onChange }: { roles: Role[]; value: string; onChange: (roleId: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="member-role" className="text-sm font-medium text-slate-800">
        Rol
      </label>
      <select
        id="member-role"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base"
      >
        {roles.map((role) => (
          <option key={role.id} value={role.id}>
            {role.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function MemberForm({
  orgPath,
  member,
  roles,
  branches,
  onClose,
  onSaved,
}: {
  orgPath: string;
  member: Member;
  roles: Role[];
  branches: Branch[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [roleId, setRoleId] = useState(member.role.id);
  const [access, setAccess] = useState<BranchAccess>({ allBranches: member.allBranches, branchIds: member.branches.map((branch) => branch.id) });
  const { run, pending, error } = useAction();
  const suspended = member.status === "SUSPENDED";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(() => api(`${orgPath}/members/${member.id}`, { method: "PATCH", body: { roleId, ...branchAccessBody(access) } }))) {
      onSaved();
    }
  }

  async function toggleStatus() {
    const question = suspended
      ? `¿Reactivar el acceso de ${member.user.name}?`
      : `¿Suspender el acceso de ${member.user.name}? No podrá entrar al local hasta que lo reactives.`;
    if (!window.confirm(question)) {
      return;
    }
    if (await run(() => api(`${orgPath}/members/${member.id}`, { method: "PATCH", body: { status: suspended ? "ACTIVE" : "SUSPENDED" } }))) {
      onSaved();
    }
  }

  return (
    <Drawer title={`Editar a ${member.user.name}`} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-5">
        {error && <Alert tone="error">{error}</Alert>}
        <p className="break-all text-sm text-slate-600">{member.user.email}</p>
        <RoleSelect roles={roles} value={roleId} onChange={setRoleId} />
        <BranchAccessField branches={branches} value={access} onChange={setAccess} />
        <div className="flex gap-2">
          <Button type="submit" loading={pending} disabled={!isBranchAccessValid(access)}>
            Guardar
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
      <div className="mt-8 border-t border-slate-200 pt-4">
        <Button variant="secondary" disabled={pending} onClick={() => void toggleStatus()}>
          {suspended ? "Reactivar acceso" : "Suspender acceso"}
        </Button>
      </div>
    </Drawer>
  );
}

/** Invitar: el enlace se muestra una sola vez (la API no lo vuelve a entregar). */
function InviteForm({ orgPath, roles, branches, onClose }: { orgPath: string; roles: Role[]; branches: Branch[]; onClose: () => void }) {
  const assignable = roles.filter((role) => !role.isSystem);
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState(assignable[0]?.id ?? roles[0]?.id ?? "");
  const [access, setAccess] = useState<BranchAccess>({ allBranches: false, branchIds: [] });
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { run, pending, error } = useAction();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async () => {
      const created = await api<CreatedInvitation>(`${orgPath}/invitations`, {
        method: "POST",
        body: { email: email.trim(), roleId, ...branchAccessBody(access) },
      });
      setLink(`${window.location.origin}/invitacion/${created.token}`);
    });
  }

  async function copy() {
    if (!link) {
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Sin permiso para el portapapeles: el enlace queda seleccionable en pantalla.
      setCopied(false);
    }
  }

  return (
    <Drawer title="Invitar persona" onClose={onClose}>
      {link ? (
        <div className="flex flex-col gap-4">
          <Alert tone="success">Invitación creada para {email.trim()}.</Alert>
          <p className="text-sm text-slate-700">
            Envíale este enlace por WhatsApp, correo u otro medio. <strong>Cópialo ahora:</strong> por seguridad no se vuelve a mostrar.
            {APP_NAME} todavía no envía correos.
          </p>
          <TextField label="Enlace de invitación" value={link} readOnly onFocus={(event) => event.target.select()} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void copy()}>{copied ? "Copiado" : "Copiar enlace"}</Button>
            <Button variant="ghost" onClick={onClose}>
              Listo
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5">
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="off" autoFocus />
          <RoleSelect roles={roles} value={roleId} onChange={setRoleId} />
          <BranchAccessField branches={branches} value={access} onChange={setAccess} />
          <div className="flex gap-2">
            <Button type="submit" loading={pending} disabled={email.trim() === "" || !roleId || !isBranchAccessValid(access)}>
              Crear invitación
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </Drawer>
  );
}
