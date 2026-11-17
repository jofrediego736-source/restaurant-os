import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

/**
 * Cifrado de los respaldos que salen del local (Google Drive), con una contraseña del Dueño:
 * AES-256-GCM (cifra y autentica: un archivo alterado o una contraseña errónea se detectan) con la
 * llave derivada por scrypt. Solo la biblioteca estándar de Node. Formato:
 *
 *   "ROSENC1\0" | log2(N) | r | p | sal (16) | iv (12) | texto cifrado | etiqueta (16)
 *
 * El encabezado completo va como dato autenticado: tampoco se puede alterar sin detectarlo.
 */
const MAGIC = Buffer.from('ROSENC1\0', 'ascii');
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 3 + SALT_BYTES + IV_BYTES;

/** Costo de scrypt: 2^17 con r=8 usa unos 128 MB y tarda alrededor de un segundo (a propósito). */
export const DEFAULT_SCRYPT = { log2N: 17, r: 8, p: 1 } as const;
export type ScryptParams = { log2N: number; r: number; p: number };

/** Largo mínimo de la contraseña de respaldos. */
export const MIN_PASSPHRASE_LENGTH = 10;

export class DecryptionError extends Error {}

function deriveKey(passphrase: string, salt: Buffer, { log2N, r, p }: ScryptParams): Buffer {
  const N = 2 ** log2N;
  return scryptSync(passphrase.normalize('NFC'), salt, 32, { N, r, p, maxmem: 256 * N * r });
}

export function encryptBackup(plain: Buffer, passphrase: string, params: ScryptParams = DEFAULT_SCRYPT): Buffer {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`La contraseña de respaldos debe tener al menos ${MIN_PASSPHRASE_LENGTH} caracteres`);
  }
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const header = Buffer.concat([MAGIC, Buffer.from([params.log2N, params.r, params.p]), salt, iv]);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(passphrase, salt, params), iv);
  cipher.setAAD(header);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([header, body, cipher.getAuthTag()]);
}

export function decryptBackup(encrypted: Buffer, passphrase: string): Buffer {
  if (encrypted.length < HEADER_BYTES + TAG_BYTES || !encrypted.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new DecryptionError('El archivo no es un respaldo cifrado del sistema');
  }
  const params: ScryptParams = {
    log2N: encrypted[MAGIC.length],
    r: encrypted[MAGIC.length + 1],
    p: encrypted[MAGIC.length + 2],
  };
  // Límites razonables: un encabezado manipulado no debe poder pedir memoria o tiempo absurdos.
  if (params.log2N < 14 || params.log2N > 20 || params.r < 1 || params.r > 16 || params.p < 1 || params.p > 4) {
    throw new DecryptionError('El respaldo cifrado tiene parámetros inválidos');
  }
  const header = encrypted.subarray(0, HEADER_BYTES);
  const salt = header.subarray(MAGIC.length + 3, MAGIC.length + 3 + SALT_BYTES);
  const iv = header.subarray(MAGIC.length + 3 + SALT_BYTES);
  const body = encrypted.subarray(HEADER_BYTES, encrypted.length - TAG_BYTES);
  const tag = encrypted.subarray(encrypted.length - TAG_BYTES);
  try {
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(passphrase, salt, params), iv);
    decipher.setAAD(header);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    throw new DecryptionError('Contraseña incorrecta, o el archivo está dañado');
  }
}
