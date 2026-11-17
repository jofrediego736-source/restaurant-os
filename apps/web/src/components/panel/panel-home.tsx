"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiError } from "@/lib/api/client";
import type { Branch } from "@/lib/api/types";
import { BackupStatusNotice } from "./backup-status-notice";
import { useCurrentOrganization } from "./panel-shell";
import { useSession } from "./session-provider";

/** Inicio del local: saludo, rol y las sucursales a las que la persona tiene acceso. */
export function PanelHome() {
  const { me } = useSession();
  const organization = useCurrentOrganization();
  const organizationId = organization?.id;
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!organizationId) {
      return;
    }
    const controller = new AbortController();
    api<Branch[]>(`/orgs/${organizationId}/branches`, { signal: controller.signal })
      .then(setBranches)
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === "AbortError") {
          return;
        }
        setError(caught instanceof ApiError ? caught.message : "No se pudieron cargar las sucursales.");
      });
    return () => controller.abort();
  }, [organizationId]);

  if (!organization) {
    return null;
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Hola, {me.name}</h1>
        <p className="text-sm text-slate-600">
          Estás en <strong>{organization.name}</strong> como <strong>{organization.role.name}</strong>.
        </p>
      </div>

      <BackupStatusNotice organization={organization} />

      <section aria-labelledby="branches-title" className="flex flex-col gap-3">
        <h2 id="branches-title" className="text-lg font-semibold text-slate-900">
          Tus sucursales
        </h2>
        {error && <Alert tone="error">{error}</Alert>}
        {!branches && !error && <Spinner label="Cargando sucursales…" />}
        {branches && branches.length === 0 && (
          <Card>
            <p className="text-sm text-slate-700">No tienes sucursales asignadas. Habla con quien administra el local.</p>
          </Card>
        )}
        {branches && branches.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {branches.map((branch) => (
              <li key={branch.id}>
                <Card className="p-5">
                  <p className="font-semibold text-slate-900">{branch.name}</p>
                  {(branch.addressLine || branch.commune) && (
                    <p className="text-sm text-slate-600">{[branch.addressLine, branch.commune].filter(Boolean).join(", ")}</p>
                  )}
                  <p className="mt-2 text-xs font-medium">
                    {!branch.isActive ? (
                      <span className="text-slate-500">Archivada</span>
                    ) : branch.acceptingOrders ? (
                      <span className="text-emerald-700">Recibiendo pedidos</span>
                    ) : (
                      <span className="text-amber-700">Pedidos en pausa</span>
                    )}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
