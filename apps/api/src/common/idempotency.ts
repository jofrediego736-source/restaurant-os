import { createHash } from 'node:crypto';
import { UnprocessableEntityException } from '@nestjs/common';
import { badRequest } from './errors.js';

/** Claves generadas por el cliente: un UUID o similar. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,100}$/;

/**
 * Exige la cabecera Idempotency-Key en operaciones que no deben repetirse (crear un pedido,
 * registrar un pago): si la petición se reintenta, la misma clave devuelve el mismo resultado.
 */
export function assertIdempotencyKey(key: string | undefined): asserts key is string {
  if (!key || !IDEMPOTENCY_KEY.test(key)) {
    throw badRequest(
      'IDEMPOTENCY_KEY_REQUIRED',
      'Envía la cabecera Idempotency-Key con un identificador único de la operación (8 a 100 letras, números, - o _)',
    );
  }
}

/** Huella de una petición, para detectar la misma clave usada con otro contenido. */
export function requestHash(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/** 422: la clave ya se usó para una operación distinta. */
export function idempotencyKeyReused(what: string): UnprocessableEntityException {
  return new UnprocessableEntityException({
    statusCode: 422,
    code: 'IDEMPOTENCY_KEY_REUSED',
    message: `Esa Idempotency-Key ya se usó para otro ${what}: genera una nueva para cada uno`,
  });
}
