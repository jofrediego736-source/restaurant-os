import { z } from 'zod';
import { ALL_PERMISSIONS, type Permission } from '../access-control/permissions.js';

const permissionList = z
  .array(z.enum([...ALL_PERMISSIONS] as [Permission, ...Permission[]], { error: 'Permiso desconocido' }))
  .max(ALL_PERMISSIONS.length);

const roleFields = {
  name: z
    .string({ error: 'El nombre del rol es obligatorio' })
    .trim()
    .min(1, { error: 'El nombre del rol es obligatorio' })
    .max(60, { error: 'El nombre del rol no puede superar los 60 caracteres' }),
  description: z
    .string()
    .trim()
    .max(255, { error: 'La descripción no puede superar los 255 caracteres' })
    .nullable()
    .optional(),
  permissions: permissionList,
};

export const createRoleSchema = z.object(roleFields);

export const updateRoleSchema = z
  .object({
    name: roleFields.name.optional(),
    description: roleFields.description,
    permissions: permissionList.optional(),
  })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    error: 'Indica al menos un campo para actualizar',
  });

export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
