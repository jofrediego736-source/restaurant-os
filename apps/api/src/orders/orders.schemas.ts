import { z } from 'zod';
import { ADVANCE_STATUSES } from './order-status.js';

/** Texto opcional. Un texto vacío se guarda como null (lo normaliza el servicio). */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, { error: `${label} no puede superar los ${max} caracteres` })
    .nullable()
    .optional();

const uuid = (label: string) => z.uuid({ error: `${label} no es válido` });

/**
 * Lo que se pidió: producto, cantidad y opciones elegidas. Nunca precios: el servidor los
 * calcula con el catálogo y los precios de la sucursal.
 */
const orderItemSchema = z.object({
  productId: uuid('El producto'),
  quantity: z
    .number({ error: 'La cantidad debe ser un número' })
    .int({ error: 'La cantidad debe ser un número entero' })
    .min(1, { error: 'La cantidad mínima es 1' })
    .max(99, { error: 'La cantidad máxima por línea es 99' }),
  optionIds: z
    .array(uuid('Una opción'), { error: 'optionIds debe ser una lista' })
    .max(50, { error: 'Demasiadas opciones en una línea' })
    .refine((ids) => new Set(ids).size === ids.length, { error: 'Una opción no puede repetirse en la misma línea' })
    .default([]),
  notes: optionalText(200, 'La nota de la línea'),
});

const items = z
  .array(orderItemSchema, { error: 'items debe ser una lista' })
  .min(1, { error: 'El pedido debe tener al menos un producto' })
  .max(100, { error: 'Un pedido puede tener como máximo 100 líneas' });

/** Calcular el total sin crear el pedido (para mostrarlo en la caja antes de confirmar). */
export const quoteOrderSchema = z.object({ items });

export const createOrderSchema = z.object({
  type: z.enum(['DINE_IN', 'TAKEAWAY'], { error: 'type debe ser DINE_IN (en el local) o TAKEAWAY (para llevar)' }),
  items,
  tableLabel: optionalText(30, 'La mesa'),
  contactName: optionalText(120, 'El nombre de contacto'),
  contactPhone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ]{6,20}$/, { error: 'El teléfono solo puede tener números, espacios y un + inicial' })
    .nullable()
    .optional(),
  notes: optionalText(500, 'La nota del pedido'),
});

const ORDER_STATUSES = ['RECEIVED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'] as const;

export const listOrdersQuery = z.object({
  /** Uno o varios estados separados por coma, p. ej. "RECEIVED,PREPARING,READY" (los activos). */
  status: z
    .string()
    .transform((value) => [...new Set(value.split(',').map((part) => part.trim()))])
    .pipe(z.array(z.enum(ORDER_STATUSES, { error: 'Estado desconocido' })).min(1, { error: 'Indica al menos un estado' }))
    .optional(),
  /** Estado de pago: sin pagar, pago parcial o pagado (igual que paymentStatus en la respuesta). */
  payment: z.enum(['UNPAID', 'PARTIAL', 'PAID'], { error: 'payment debe ser UNPAID, PARTIAL o PAID' }).optional(),
  /** Día del pedido (zona horaria del local), formato AAAA-MM-DD. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'date debe tener el formato AAAA-MM-DD' })
    .optional(),
  limit: z.coerce
    .number({ error: 'limit debe ser un número' })
    .int({ error: 'limit debe ser un número entero' })
    .min(1, { error: 'limit debe ser al menos 1' })
    .max(100, { error: 'limit no puede superar 100' })
    .default(50),
  before: uuid('before').optional(),
  /** "items": cada pedido trae sus productos, opciones y notas (pantalla de cocina). */
  include: z.enum(['items'], { error: 'include solo acepta "items"' }).optional(),
});

export type OrderItemInput = z.infer<typeof orderItemSchema>;
export type QuoteOrderInput = z.infer<typeof quoteOrderSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersQuery>;

/** Avanzar el pedido al estado siguiente. */
export const advanceOrderSchema = z.object({
  status: z.enum(ADVANCE_STATUSES, {
    error: 'status debe ser PREPARING, READY o COMPLETED (para cancelar usa /cancel)',
  }),
});

export const cancelOrderSchema = z.object({
  reason: z
    .string({ error: 'El motivo de la cancelación es obligatorio' })
    .trim()
    .min(3, { error: 'El motivo debe tener al menos 3 caracteres' })
    .max(300, { error: 'El motivo no puede superar los 300 caracteres' }),
});

export type AdvanceOrderInput = z.infer<typeof advanceOrderSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
