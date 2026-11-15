import { z } from 'zod';

const isoDate = (label: string) =>
  z.string({ error: `${label} es obligatoria` }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: `${label} debe tener el formato AAAA-MM-DD` });

/** Días como máximo de un reporte: un trimestre. */
export const MAX_REPORT_DAYS = 92;

const DAY_MS = 86_400_000;

export const salesReportQuery = z
  .object({
    /** Primer día del negocio incluido (zona horaria del local). */
    from: isoDate('La fecha desde'),
    /** Último día incluido. */
    to: isoDate('La fecha hasta'),
    /** Una sucursal; sin ella, todas las que la persona puede ver. */
    branchId: z.uuid({ error: 'branchId debe ser el id de una sucursal' }).optional(),
  })
  .refine((query) => query.from <= query.to, { error: 'La fecha desde no puede ser posterior a la fecha hasta', path: ['from'] })
  .refine((query) => (Date.parse(query.to) - Date.parse(query.from)) / DAY_MS < MAX_REPORT_DAYS, {
    error: `El período no puede superar ${MAX_REPORT_DAYS} días`,
    path: ['to'],
  });

export type SalesReportQuery = z.infer<typeof salesReportQuery>;
