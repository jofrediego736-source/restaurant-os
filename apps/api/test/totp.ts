import { createHmac } from 'node:crypto';

// Generador TOTP independiente (RFC 6238: SHA-1, 6 dígitos, pasos de 30 s) para las pruebas:
// calcula los códigos como lo haría la app autenticadora del usuario, sin usar el paquete.

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS = 30_000;

function base32Decode(input: string): Buffer {
  let bits = '';
  for (const char of input.replace(/=+$/, '').toUpperCase()) {
    const index = BASE32.indexOf(char);
    if (index === -1) {
      throw new Error('Secreto base32 inválido');
    }
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

/** Código del paso actual desplazado en `offset` pasos (-1 = el anterior). */
export function totp(secret: string, offset = 0, now = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / STEP_MS) + offset));
  const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const start = hmac[hmac.length - 1] & 0x0f;
  const value = (hmac.readUInt32BE(start) & 0x7fffffff) % 1_000_000;
  return value.toString().padStart(6, '0');
}

/**
 * Espera, si hace falta, a que queden al menos 5 s del paso actual: así un código calculado
 * aquí no cambia de paso antes de que el servidor lo compruebe.
 */
export async function awaitStableStep(): Promise<void> {
  const remaining = STEP_MS - (Date.now() % STEP_MS);
  if (remaining < 5_000) {
    await new Promise((resolve) => setTimeout(resolve, remaining + 100));
  }
}
