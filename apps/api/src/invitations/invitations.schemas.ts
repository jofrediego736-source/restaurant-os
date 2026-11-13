import { z } from 'zod';
import { newPassword, personName } from '../auth/auth.schemas.js';

export const createInvitationSchema = z
  .object({
    email: z
      .string({ error: 'El email es obligatorio' })
      .trim()
      .toLowerCase()
      .pipe(z.email({ error: 'El email no es válido' }).max(254, { error: 'El email es demasiado largo' })),
    roleId: z.uuid({ error: 'roleId debe ser el id de un rol' }),
    allBranches: z.boolean().optional(),
    branchIds: z
      .array(z.uuid({ error: 'Cada sucursal debe indicarse por su id' }))
      .max(100, { error: 'No se pueden asignar más de 100 sucursales' })
      .optional(),
  })
  .refine((input) => !(input.allBranches === true && input.branchIds !== undefined), {
    error: 'Con acceso a todas las sucursales no se asignan sucursales específicas',
    path: ['branchIds'],
  });

/** Cuenta nueva: nombre y contraseña. Cuenta existente (con sesión iniciada): cuerpo vacío. */
export const acceptInvitationSchema = z
  .object({
    name: personName.optional(),
    password: newPassword.optional(),
  })
  .refine((input) => (input.name === undefined) === (input.password === undefined), {
    error: 'Indica tu nombre y una contraseña para crear tu cuenta',
    path: ['password'],
  });

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
