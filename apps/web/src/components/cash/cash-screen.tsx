"use client";

import { useState } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { useSession } from "@/components/panel/session-provider";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import type { Branch, CashRegister, ClosedSessionSummary } from "@/lib/api/types";
import { readPreference, writePreference } from "@/lib/browser-storage";
import { describeDifference, formatDateTime } from "@/lib/date";
import { formatMoney } from "@/lib/format";
import { can, canAny } from "@/lib/permissions";
import { useApiData } from "@/lib/use-api-data";
import { RegistersPanel } from "./registers-panel";
import { SessionView } from "./session-view";

/**
 * Pantalla Caja: cajas de la sucursal, el turno elegido y el historial de cierres. Las
 * diferencias del historial solo las ve quien tiene cash.view.
 */
export function CashScreen() {
  const organization = useCurrentOrganization();
  const { me } = useSession();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const branches = useApiData<Branch[]>(orgPath && `${orgPath}/branches`);
  const [chosenBranchId, setChosenBranchId] = useState<string | null>(() => readPreference("cash-branch"));
  const activeBranches = branches.data?.filter((branch) => branch.isActive) ?? [];
  const branch = activeBranches.find((item) => item.id === chosenBranchId) ?? activeBranches[0] ?? null;
  const branchPath = orgPath && branch ? `${orgPath}/branches/${branch.id}` : null;
  const registers = useApiData<CashRegister[]>(branchPath && `${branchPath}/cash-registers`);
  const history = useApiData<{ items: ClosedSessionSummary[] }>(branchPath && `${branchPath}/cash-sessions?status=CLOSED&limit=20`);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  if (!organization) {
    return null;
  }
  if (!canAny(organization, ["cash.operate", "cash.view"])) {
    return <Alert tone="error">No tienes permiso para usar la caja.</Alert>;
  }
  const loadError = branches.error ?? registers.error ?? history.error;
  if (loadError) {
    return <Alert tone="error">{loadError}</Alert>;
  }
  if (!branches.data) {
    return <Spinner label="Cargando sucursales…" />;
  }
  if (!branch || !branchPath) {
    return <Alert>No tienes sucursales activas asignadas.</Alert>;
  }

  const canOperate = can(organization, "cash.operate");
  const canSeeAmounts = can(organization, "cash.view");
  // Por defecto, el turno abierto de la persona (o el primero abierto).
  const openSessions = (registers.data ?? []).flatMap((register) => (register.openSession ? [register.openSession] : []));
  const defaultSession = openSessions.find((session) => session.openedBy?.id === me.id) ?? openSessions[0];
  const sessionId = selectedSessionId ?? defaultSession?.id ?? null;

  function refresh() {
    registers.reload();
    history.reload();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">Caja</h1>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="cash-branch" className="text-sm font-medium text-slate-800">
            Sucursal
          </label>
          <select
            id="cash-branch"
            value={branch.id}
            onChange={(event) => {
              setChosenBranchId(event.target.value);
              setSelectedSessionId(null);
              writePreference("cash-branch", event.target.value);
            }}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base"
          >
            {activeBranches.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(18rem,22rem)_1fr]">
        <div className="flex flex-col gap-6">
          {registers.data ? (
            <RegistersPanel
              branchPath={branchPath}
              registers={registers.data}
              canOperate={canOperate}
              canManage={can(organization, "cash_registers.manage")}
              selectedSessionId={sessionId}
              onSelectSession={setSelectedSessionId}
              onChanged={refresh}
            />
          ) : (
            <Spinner label="Cargando cajas…" />
          )}
          <Card className="flex flex-col gap-3 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Últimos cierres</h2>
            {!history.data ? (
              <Spinner />
            ) : history.data.items.length === 0 ? (
              <p className="text-sm text-slate-600">Aún no hay turnos cerrados.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {history.data.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedSessionId(item.id)}
                      aria-current={item.id === sessionId ? "true" : undefined}
                      className={`flex min-h-11 w-full flex-col items-start rounded-lg px-3 py-2 text-left text-sm ${item.id === sessionId ? "bg-brand-soft" : "hover:bg-slate-100"}`}
                    >
                      <span className="font-medium text-slate-900">
                        {item.register.name} · {item.closedAt ? formatDateTime(item.closedAt) : "—"}
                      </span>
                      <span className="text-xs text-slate-600">
                        Cerró {item.closedBy?.name ?? "—"}
                        {canSeeAmounts && item.difference !== undefined && ` · ${describeDifference(item.difference, formatMoney)}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div>
          {sessionId ? (
            <SessionView key={sessionId} branchPath={branchPath} sessionId={sessionId} canOperate={canOperate} onChanged={refresh} />
          ) : (
            <Card>
              <p className="text-sm text-slate-700">
                {canOperate ? "No hay turnos abiertos. Abre uno en una de las cajas para empezar." : "No hay turnos abiertos en esta sucursal."}
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
