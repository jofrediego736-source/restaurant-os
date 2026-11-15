import { z } from 'zod';

/**
 * Áreas del registro de actividad y los prefijos de acción que incluye cada una. El punto final
 * evita mezclar "branch." (sucursales) con "branch_product." (catálogo por sucursal).
 */
export const AUDIT_AREA_PREFIXES = {
  catalog: ['category.', 'categories.', 'product.', 'products.', 'modifier_group.', 'modifier_option.', 'modifier_options.', 'branch_product.', 'branch_modifier_option.'],
  orders: ['order.'],
  payments: ['payment.', 'payment_method.', 'payment_methods.'],
  cash: ['cash_register.', 'cash_session.', 'cash_movement.'],
  team: ['member.', 'invitation.', 'role.'],
  branches: ['branch.'],
  organization: ['organization.'],
} as const;

export type AuditArea = keyof typeof AUDIT_AREA_PREFIXES;
const AUDIT_AREAS = Object.keys(AUDIT_AREA_PREFIXES) as [AuditArea, ...AuditArea[]];

export const listAuditLogsQuery = z.object({
  limit: z.coerce
    .number({ error: 'limit debe ser un número' })
    .int({ error: 'limit debe ser un número entero' })
    .min(1, { error: 'limit debe ser al menos 1' })
    .max(100, { error: 'limit no puede superar 100' })
    .default(50),
  before: z.uuid({ error: 'before debe ser el id de un registro' }).optional(),
  /** Área del local a la que pertenece la acción. */
  area: z.enum(AUDIT_AREAS, { error: `area debe ser uno de: ${AUDIT_AREAS.join(', ')}` }).optional(),
  /** Solo lo que hizo esta persona (id de usuario). */
  actorUserId: z.uuid({ error: 'actorUserId debe ser el id de un usuario' }).optional(),
  /** Día (zona horaria del local), formato AAAA-MM-DD. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'date debe tener el formato AAAA-MM-DD' })
    .optional(),
});

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuery>;
