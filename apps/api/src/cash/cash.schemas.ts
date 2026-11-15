import { z } from 'zod';

const MAX_AMOUNT = 999_999_999;

const amount = (label: string, min: number) =>
  z
    .number({ error: `${label} debe ser un número` })
    .int({ error: `${label} debe ser un número entero (sin decimales)` })
    .min(min, { error: `${label} debe ser al menos ${min}` })
    .max(MAX_AMOUNT, { error: `${label} supera el máximo permitido` });

const registerName = z
  .string({ error: 'El nombre de la caja es obligatorio' })
  .trim()
  .min(1, { error: 'El nombre de la caja es obligatorio' })
  .max(60, { error: 'El nombre de la caja no puede superar los 60 caracteres' });

export const createCashRegisterSchema = z.object({ name: registerName });

export const updateCashRegisterSchema = z
  .object({ name: registerName.optional(), isActive: z.boolean().optional() })
  .refine((input) => input.name !== undefined || input.isActive !== undefined, {
    error: 'Indica al menos un campo para actualizar',
  });

export const openCashSessionSchema = z.object({
  registerId: z.uuid({ error: 'La caja no es válida' }),
  /** Efectivo con que se abre el cajón (puede ser 0). */
  openingFloat: amount('El fondo inicial', 0),
  notes: z.string().trim().max(300, { error: 'La nota no puede superar los 300 caracteres' }).optional(),
});

export const cashMovementSchema = z.object({
  type: z.enum(['IN', 'OUT'], { error: 'type debe ser IN (entra efectivo) u OUT (sale efectivo)' }),
  amount: amount('El monto', 1),
  reason: z
    .string({ error: 'El motivo es obligatorio' })
    .trim()
    .min(3, { error: 'El motivo debe tener al menos 3 caracteres' })
    .max(300, { error: 'El motivo no puede superar los 300 caracteres' }),
});

/** Cierre: el efectivo contado y, si no cuadra, un comentario (lo exige el servicio). */
export const closeCashSessionSchema = z
  .object({
    countedCash: amount('El efectivo contado', 0),
    notes: z.string().trim().max(500, { error: 'El comentario no puede superar los 500 caracteres' }).optional(),
    /** Efectivo que queda en el cajón para el turno siguiente. El resto se retira. */
    cashLeftInDrawer: amount('El efectivo que queda en el cajón', 0).optional(),
  })
  .refine((input) => input.cashLeftInDrawer === undefined || input.cashLeftInDrawer <= input.countedCash, {
    error: 'No puede quedar en el cajón más efectivo que el contado',
    path: ['cashLeftInDrawer'],
  });

export const listCashSessionsQuery = z.object({
  status: z.enum(['OPEN', 'CLOSED'], { error: 'status debe ser OPEN o CLOSED' }).optional(),
  registerId: z.uuid({ error: 'La caja no es válida' }).optional(),
  limit: z.coerce
    .number({ error: 'limit debe ser un número' })
    .int({ error: 'limit debe ser un número entero' })
    .min(1, { error: 'limit debe ser al menos 1' })
    .max(100, { error: 'limit no puede superar 100' })
    .default(50),
  before: z.uuid({ error: 'before no es válido' }).optional(),
});

export type CreateCashRegisterInput = z.infer<typeof createCashRegisterSchema>;
export type UpdateCashRegisterInput = z.infer<typeof updateCashRegisterSchema>;
export type OpenCashSessionInput = z.infer<typeof openCashSessionSchema>;
export type CashMovementInput = z.infer<typeof cashMovementSchema>;
export type ListCashSessionsQuery = z.infer<typeof listCashSessionsQuery>;
export type CloseCashSessionInput = z.infer<typeof closeCashSessionSchema>;
