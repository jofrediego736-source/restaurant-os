"use client";

import { Alert } from "@/components/ui/alert";
import type { BackupStatus, MyOrganization } from "@/lib/api/types";
import { formatDateTime } from "@/lib/date";
import { can } from "@/lib/permissions";
import { useApiData } from "@/lib/use-api-data";

/**
 * Estado de las copias de seguridad del PC del local, para quien administra el local. Una alerta
 * clara si lleva más de 2 días sin copias: así el problema no queda escondido en un registro.
 * En desarrollo (sin respaldos configurados) no muestra nada.
 */
export function BackupStatusNotice({ organization }: { organization: MyOrganization }) {
  const allowed = can(organization, "organization.manage");
  const status = useApiData<BackupStatus>(allowed ? `/orgs/${organization.id}/backup-status` : null);
  const data = status.data;
  if (!allowed || !data || !data.enabled) {
    return null;
  }
  const howToBackup = "Para hacer una copia ahora: en el PC del local, deploy\\windows\\respaldar-ahora.cmd.";

  if (data.stale) {
    return (
      <Alert tone="error">
        <p className="font-semibold">
          {data.lastBackupAt ? `La última copia de seguridad es del ${formatDateTime(data.lastBackupAt)}.` : "Todavía no hay copias de seguridad."}
        </p>
        <p>Si el PC del local falla, se perderían los datos posteriores. Revisa que el PC esté encendido y con el sistema funcionando.</p>
        {data.lastError && <p>Último error: {data.lastError}</p>}
        <p>{howToBackup}</p>
      </Alert>
    );
  }
  return (
    <Alert tone={data.lastError ? "error" : "success"}>
      <p>
        Última copia de seguridad: <strong>{data.lastBackupAt && formatDateTime(data.lastBackupAt)}</strong>
        {data.driveEnabled
          ? ` · Google Drive: ${data.lastDriveCopyAt ? formatDateTime(data.lastDriveCopyAt) : "sin copias todavía"}`
          : " · Copia en Google Drive no activada"}
      </p>
      {data.lastError && <p>Atención: {data.lastError}</p>}
    </Alert>
  );
}
