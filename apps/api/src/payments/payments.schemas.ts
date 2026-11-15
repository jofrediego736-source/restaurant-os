import { z } from 'zod';

const MAX_AMOUNT = 999_999_999;

const amount = (label: string, min: number) =>
  z
    .number({ error: `${label} debe ser un número` })
    .int({ error: `${label} debe ser un número entero (sin decimales)` })
    .min(min, { error: `${label} debe ser al menos ${min}` })
    .max(MAX_AMOUNT, { error: `${label} supera el máximo permitido` });

// ─── Medios de pago ─────────────────────────────────────────────────────────

const kind = z.enum(['CASH', 'CARD', 'TRANSFER', 'OTHER'], {
  error: 'kind debe ser CASH (efectivo), CARD (tarjeta), TRANSFER (transferencia) u OTHER',
});

const methodName = z
  .string({ error: 'El nombre del medio de pago es obligatorio' })
  .trim()
  .min(1, { error: 'El nombre del medio de pago es obligatorio' })
  .max(60, { error: 'El nombre no puede superar los 60 caracteres' });

export const createPaymentMethodSchema = z.object({
  name: methodName,
  kind,
  requiresReference: z.boolean().default(false),
});

export const updatePaymentMethodSchema = z
  .object({
    name: methodName.optional(),
    kind: kind.optional(),
    requiresReference: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    error: 'Indica al menos un campo para actualizar',
  });

// ─── Pagos de un pedido ─────────────────────────────────────────────────────

export const recordPaymentSchema = z.object({
  paymentMethodId: z.uuid({ error: 'El medio de pago no es válido' }),
  /** Monto abonado al pedido (sin la propina). */
  amount: amount('El monto', 1),
  /** Propina que marcó el comprobante del POS, si hubo. */
  tipAmount: amount('La propina', 0).default(0),
  /** Solo en efectivo: lo que entregó el cliente, para calcular el vuelto. */
  cashTendered: amount('El efectivo recibido', 1).optional(),
  reference: z
    .string()
    .trim()
    .max(100, { error: 'El número de operación no puede superar los 100 caracteres' })
    .optional(),
  /** Turno de caja abierto en que entra el pago. Obligatorio en efectivo; opcional en los demás. */
  cashSessionId: z.uuid({ error: 'El turno de caja no es válido' }).optional(),
});

export const voidPaymentSchema = z.object({
  reason: z
    .string({ error: 'El motivo de la anulación es obligatorio' })
    .trim()
    .min(3, { error: 'El motivo debe tener al menos 3 caracteres' })
    .max(300, { error: 'El motivo no puede superar los 300 caracteres' }),
});

export type CreatePaymentMethodInput = z.infer<typeof createPaymentMethodSchema>;
export type UpdatePaymentMethodInput = z.infer<typeof updatePaymentMethodSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type VoidPaymentInput = z.infer<typeof voidPaymentSchema>;
