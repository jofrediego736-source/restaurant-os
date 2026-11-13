import { z } from 'zod';

export const updateMemberSchema = z
  .object({
    roleId: z.uuid({ error: 'roleId debe ser el id de un rol' }).optional(),
    allBranches: z.boolean().optional(),
    branchIds: z
      .array(z.uuid({ error: 'Cada sucursal debe indicarse por su id' }))
      .max(100, { error: 'No se pueden asignar más de 100 sucursales' })
      .optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED'], { error: 'status debe ser ACTIVE o SUSPENDED' }).optional(),
  })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    error: 'Indica al menos un campo para actualizar',
  })
  .refine((input) => !(input.allBranches === true && input.branchIds !== undefined), {
    error: 'Con acceso a todas las sucursales no se asignan sucursales específicas',
    path: ['branchIds'],
  });

export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
