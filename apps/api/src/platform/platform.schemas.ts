import { z } from 'zod';

export const listOrganizationsQuery = z.object({
  /** Busca en el nombre y el identificador del local (sin distinguir mayúsculas). */
  search: z.string().trim().max(120, { error: 'La búsqueda no puede superar los 120 caracteres' }).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED'], { error: 'status debe ser ACTIVE o SUSPENDED' }).optional(),
  limit: z.coerce
    .number({ error: 'limit debe ser un número' })
    .int({ error: 'limit debe ser un número entero' })
    .min(1, { error: 'limit debe ser al menos 1' })
    .max(100, { error: 'limit no puede superar 100' })
    .default(50),
  before: z.uuid({ error: 'before debe ser el id de un local' }).optional(),
});

/** Suspender o reactivar un local: el motivo es obligatorio y queda en la auditoría del local. */
export const updateOrganizationStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED'], { error: 'status debe ser ACTIVE o SUSPENDED' }),
  reason: z
    .string({ error: 'El motivo es obligatorio' })
    .trim()
    .min(10, { error: 'El motivo debe tener al menos 10 caracteres' })
    .max(500, { error: 'El motivo no puede superar los 500 caracteres' }),
});

export type ListOrganizationsQuery = z.infer<typeof listOrganizationsQuery>;
export type UpdateOrganizationStatusInput = z.infer<typeof updateOrganizationStatusSchema>;
