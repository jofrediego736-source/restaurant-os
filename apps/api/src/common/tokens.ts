import { createHash, randomBytes } from 'node:crypto';

/** Token aleatorio de 256 bits, apto para URL (base64url, 43 caracteres). */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 en base64url: lo que se guarda en la base de datos en lugar del token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}
