import { z } from 'zod';

/** Texto opcional. Un texto vacío se guarda como null (lo normaliza el servicio). */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, { error: `${label} no puede superar los ${max} caracteres` })
    .nullable()
    .optional();

const branchFields = {
  name: z
    .string({ error: 'El nombre de la sucursal es obligatorio' })
    .trim()
    .min(1, { error: 'El nombre de la sucursal es obligatorio' })
    .max(80, { error: 'El nombre de la sucursal no puede superar los 80 caracteres' }),
  addressLine: optionalText(200, 'La dirección'),
  commune: optionalText(80, 'La comuna'),
  city: optionalText(80, 'La ciudad'),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ]{6,20}$/, { error: 'El teléfono solo puede tener números, espacios y un + inicial' })
    .nullable()
    .optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
};

/** Latitud y longitud van juntas: una sin la otra no ubica nada. */
const coordinatesTogether = (input: { latitude?: number | null; longitude?: number | null }) =>
  (input.latitude === undefined) === (input.longitude === undefined) &&
  (input.latitude === null) === (input.longitude === null);

export const createBranchSchema = z
  .object(branchFields)
  .refine(coordinatesTogether, { error: 'Indica latitud y longitud juntas', path: ['longitude'] });

export const updateBranchSchema = z
  .object({
    ...branchFields,
    name: branchFields.name.optional(),
    isActive: z.boolean().optional(),
    acceptingOrders: z.boolean().optional(),
  })
  .refine(coordinatesTogether, { error: 'Indica latitud y longitud juntas', path: ['longitude'] })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    error: 'Indica al menos un campo para actualizar',
  });

export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
