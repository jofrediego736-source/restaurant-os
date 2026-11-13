import { z } from 'zod';

/**
 * Código de 6 dígitos de la app autenticadora. Sin .transform(): Swagger no puede describirlo;
 * el frontend quita los espacios antes de enviarlo.
 */
const totpCode = z
  .string({ error: 'El código es obligatorio' })
  .trim()
  .regex(/^\d{6}$/, { error: 'El código debe tener 6 dígitos' });

/** Código de recuperación tal como se mostró (el paquete normaliza guiones y mayúsculas). */
const recoveryCode = z
  .string({ error: 'El código de recuperación es obligatorio' })
  .trim()
  .min(1, { error: 'El código de recuperación es obligatorio' })
  .max(64, { error: 'El código de recuperación no es válido' });

export const mfaCodeSchema = z.object({ code: totpCode });

/** Completar el inicio de sesión: un código de la app o uno de recuperación, no ambos. */
export const mfaVerifySchema = z
  .object({ code: totpCode.optional(), recoveryCode: recoveryCode.optional() })
  .refine((body) => (body.code === undefined) !== (body.recoveryCode === undefined), {
    error: 'Envía un código de la app o un código de recuperación (solo uno)',
  });

export type MfaCodeInput = z.infer<typeof mfaCodeSchema>;
export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>;
