import { z } from 'zod';

export const listAuditLogsQuery = z.object({
  limit: z.coerce
    .number({ error: 'limit debe ser un número' })
    .int({ error: 'limit debe ser un número entero' })
    .min(1, { error: 'limit debe ser al menos 1' })
    .max(100, { error: 'limit no puede superar 100' })
    .default(50),
  before: z.uuid({ error: 'before debe ser el id de un registro' }).optional(),
});

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuery>;
