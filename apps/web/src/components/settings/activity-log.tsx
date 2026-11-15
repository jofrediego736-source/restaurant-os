"use client";

import { useState } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api/client";
import type { AuditEntry, Member } from "@/lib/api/types";
import { actionLabel, AUDIT_AREAS, describeChanges } from "@/lib/audit";
import { formatDateTime } from "@/lib/date";
import { can } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";

type Page = { items: AuditEntry[]; nextCursor: string | null };
type Filters = { area: string; actorUserId: string; date: string };

function query(filters: Filters, before?: string): string {
  const params = new URLSearchParams({ limit: "50" });
  for (const [key, value] of Object.entries(filters)) {
    if (value) {
      params.set(key, value);
    }
  }
  if (before) {
    params.set("before", before);
  }
  return params.toString();
}

/**
 * Registro de actividad del local (audit.view): quién hizo qué y cuándo, con lo que cambió.
 * El filtro por persona usa la lista del equipo, que solo ve quien tiene members.manage.
 */
export function ActivityLog() {
  const organization = useCurrentOrganization();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const canListMembers = organization ? can(organization, "members.manage") : false;
  const members = useApiData<Member[]>(orgPath && canListMembers ? `${orgPath}/members` : null);
  const [filters, setFilters] = useState<Filters>({ area: "", actorUserId: "", date: "" });
  const listPath = orgPath && `${orgPath}/audit-logs?${query(filters)}`;
  const firstPage = useApiData<Page>(listPath);
  const [more, setMore] = useState<{ path: string; items: AuditEntry[]; nextCursor: string | null } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const loadMore = useAction();

  if (!organization || !orgPath || !listPath) {
    return null;
  }
  const extra = more?.path === listPath ? more : null;
  const items = [...(firstPage.data?.items ?? []), ...(extra?.items ?? [])];
  const nextCursor = extra ? extra.nextCursor : (firstPage.data?.nextCursor ?? null);

  async function fetchMore() {
    if (!nextCursor || !orgPath || !listPath) {
      return;
    }
    await loadMore.run(async () => {
      const page = await api<Page>(`${orgPath}/audit-logs?${query(filters, nextCursor)}`);
      setMore({ path: listPath, items: [...(extra?.items ?? []), ...page.items], nextCursor: page.nextCursor });
    });
  }

  const selectClass = "min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base";

  return (
    <div className="flex flex-col gap-4">
      <Card className="grid gap-3 p-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="audit-area" className="text-sm font-medium text-slate-800">
            Área
          </label>
          <select id="audit-area" value={filters.area} onChange={(event) => setFilters({ ...filters, area: event.target.value })} className={selectClass}>
            <option value="">Todas</option>
            {AUDIT_AREAS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {canListMembers && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="audit-actor" className="text-sm font-medium text-slate-800">
              Persona
            </label>
            <select
              id="audit-actor"
              value={filters.actorUserId}
              onChange={(event) => setFilters({ ...filters, actorUserId: event.target.value })}
              className={selectClass}
            >
              <option value="">Todas</option>
              {members.data?.map((member) => (
                <option key={member.id} value={member.user.id}>
                  {member.user.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="audit-date" className="text-sm font-medium text-slate-800">
            Día
          </label>
          <input id="audit-date" type="date" value={filters.date} onChange={(event) => setFilters({ ...filters, date: event.target.value })} className={selectClass} />
        </div>
      </Card>

      {firstPage.error && <Alert tone="error">{firstPage.error}</Alert>}
      {!firstPage.data && !firstPage.error && <Spinner label="Cargando la actividad…" />}
      {firstPage.data && items.length === 0 && (
        <Card>
          <p className="text-sm text-slate-700">No hay actividad con estos filtros.</p>
        </Card>
      )}
      {items.length > 0 && (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {items.map((entry) => {
              const rows = describeChanges(entry.changes);
              const expanded = open === entry.id;
              return (
                <li key={entry.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-900">
                        <span className="font-semibold">{entry.actor?.name ?? "Sistema"}</span> · {actionLabel(entry.action)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDateTime(entry.createdAt)}
                        {entry.ipAddress && ` · IP ${entry.ipAddress}`}
                      </p>
                    </div>
                    {rows.length > 0 && (
                      <Button variant="ghost" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : entry.id)}>
                        {expanded ? "Ocultar" : "Ver cambios"}
                      </Button>
                    )}
                  </div>
                  {expanded && (
                    <dl className="mt-2 grid gap-1 rounded-lg bg-slate-50 p-3 text-sm">
                      {rows.map((row) => (
                        <div key={row.label} className="flex flex-wrap gap-x-2">
                          <dt className="font-medium text-slate-700">{row.label}:</dt>
                          <dd className="break-all text-slate-900">
                            {row.before !== null && row.after !== null ? `${row.before} → ${row.after}` : (row.after ?? row.before)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {loadMore.error && <Alert tone="error">{loadMore.error}</Alert>}
      {nextCursor && (
        <Button variant="secondary" loading={loadMore.pending} onClick={() => void fetchMore()} className="self-center">
          Cargar más
        </Button>
      )}
    </div>
  );
}
