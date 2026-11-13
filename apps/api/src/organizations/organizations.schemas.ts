import { z } from 'zod';

/** Zona horaria IANA que el motor de JavaScript reconoce (p. ej. America/Santiago). */
export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('es-CL', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

export const updateOrganizationSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, { error: 'El nombre del local es obligatorio' })
      .max(120, { error: 'El nombre del local no puede superar los 120 caracteres' })
      .optional(),
    timezone: z
      .string()
      .trim()
      .refine(isValidTimeZone, { error: 'La zona horaria no es válida (ejemplo: America/Santiago)' })
      .optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .refine((code) => CURRENCIES.has(code), { error: 'La moneda debe ser un código ISO 4217 (ejemplo: CLP)' })
      .optional(),
  })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    error: 'Indica al menos un campo para actualizar',
  });

export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
