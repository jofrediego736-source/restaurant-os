import { createHash } from 'node:crypto';

/**
 * Paquete de respaldo: la base de datos (pg_dump en formato personalizado) más la llave del segundo
 * factor (MFA_ENCRYPTION_KEY), sin la cual los secretos TOTP de la copia no se podrían descifrar al
 * restaurar en otro PC. Formato:
 *
 *   "ROSBAK1\n" | largo del encabezado (uint32 BE) | encabezado JSON | dump
 *
 * El encabezado guarda la huella SHA-256 del dump: un archivo dañado se detecta al abrirlo.
 */
const MAGIC = Buffer.from('ROSBAK1\n', 'ascii');

export type BundleHeader = {
  format: 1;
  createdAt: string;
  mfaKey: string;
  dumpBytes: number;
  dumpSha256: string;
};

export class InvalidBackupError extends Error {}

export function packBundle(dump: Buffer, mfaKey: string, createdAt: Date = new Date()): Buffer {
  const header: BundleHeader = {
    format: 1,
    createdAt: createdAt.toISOString(),
    mfaKey,
    dumpBytes: dump.length,
    dumpSha256: createHash('sha256').update(dump).digest('hex'),
  };
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(json.length);
  return Buffer.concat([MAGIC, length, json, dump]);
}

export function unpackBundle(bundle: Buffer): { header: BundleHeader; dump: Buffer } {
  if (bundle.length < MAGIC.length + 4 || !bundle.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new InvalidBackupError('El archivo no es un respaldo del sistema (¿está cifrado?)');
  }
  const jsonLength = bundle.readUInt32BE(MAGIC.length);
  const jsonStart = MAGIC.length + 4;
  if (jsonStart + jsonLength > bundle.length) {
    throw new InvalidBackupError('El respaldo está incompleto o dañado');
  }
  let header: BundleHeader;
  try {
    header = JSON.parse(bundle.subarray(jsonStart, jsonStart + jsonLength).toString('utf8')) as BundleHeader;
  } catch {
    throw new InvalidBackupError('El respaldo está dañado (encabezado ilegible)');
  }
  if (header.format !== 1 || typeof header.mfaKey !== 'string' || typeof header.dumpSha256 !== 'string') {
    throw new InvalidBackupError('Formato de respaldo desconocido');
  }
  const dump = bundle.subarray(jsonStart + jsonLength);
  if (dump.length !== header.dumpBytes || createHash('sha256').update(dump).digest('hex') !== header.dumpSha256) {
    throw new InvalidBackupError('El respaldo está dañado (la base de datos no coincide con su huella)');
  }
  return { header, dump };
}
