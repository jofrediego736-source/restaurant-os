import { readFile } from 'node:fs/promises';

/** Días sin respaldo a partir de los cuales el panel muestra una alerta. */
export const STALE_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

export type BackupStatus =
  | { enabled: false }
  | {
      enabled: true;
      lastBackupAt: string | null;
      driveEnabled: boolean;
      lastDriveCopyAt: string | null;
      lastError: string | null;
      lastErrorAt: string | null;
      /** Sin respaldo o con el último hace más de 2 días. */
      stale: boolean;
    };

const isoOrNull = (value: unknown): string | null =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null;

/**
 * Estado de los respaldos según el archivo que escribe el script del PC del local. Solo se
 * devuelven campos conocidos y con el tipo esperado: el archivo podría estar dañado o a medias.
 */
export async function readBackupStatus(file: string | undefined, now: Date = new Date()): Promise<BackupStatus> {
  if (!file) {
    return { enabled: false };
  }
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      raw = parsed as Record<string, unknown>;
    }
  } catch {
    // Todavía no hay respaldos (o el archivo no se pudo leer): se informa como "sin respaldo".
  }
  const lastBackupAt = isoOrNull(raw.lastBackupAt);
  return {
    enabled: true,
    lastBackupAt,
    driveEnabled: raw.driveEnabled === true,
    lastDriveCopyAt: isoOrNull(raw.lastDriveCopyAt),
    lastError: typeof raw.lastError === 'string' && raw.lastError !== '' ? raw.lastError.slice(0, 500) : null,
    lastErrorAt: isoOrNull(raw.lastErrorAt),
    stale: lastBackupAt === null || now.getTime() - Date.parse(lastBackupAt) > STALE_AFTER_MS,
  };
}
