import { z } from 'zod';

/** Email sin espacios y en minúsculas, para que "Diego@x.com" y "diego@x.com" sean la misma cuenta. */
const email = z
  .string({ error: 'El email es obligatorio' })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'El email no es válido' }).max(254, { error: 'El email es demasiado largo' }));

/** Longitud antes que complejidad (NIST). El máximo evita saturar el servidor con contraseñas enormes. */
export const newPassword = z
  .string({ error: 'La contraseña es obligatoria' })
  .min(12, { error: 'La contraseña debe tener al menos 12 caracteres' })
  .max(128, { error: 'La contraseña no puede superar los 128 caracteres' });

export const personName = z
  .string({ error: 'El nombre es obligatorio' })
  .trim()
  .min(1, { error: 'El nombre es obligatorio' })
  .max(120, { error: 'El nombre no puede superar los 120 caracteres' });

export const signUpSchema = z.object({
  organizationName: z
    .string({ error: 'El nombre del local es obligatorio' })
    .trim()
    .min(1, { error: 'El nombre del local es obligatorio' })
    .max(120, { error: 'El nombre del local no puede superar los 120 caracteres' }),
  slug: z
    .string({ error: 'El identificador del local es obligatorio' })
    .trim()
    .toLowerCase()
    .min(3, { error: 'El identificador debe tener al menos 3 caracteres' })
    .max(60, { error: 'El identificador no puede superar los 60 caracteres' })
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
      error: 'El identificador solo puede tener minúsculas, números y guiones (p. ej. "sushi-tokio")',
    }),
  name: personName,
  email,
  password: newPassword,
});

export const signInSchema = z.object({
  email,
  // Al iniciar sesión no se exige el mínimo de 12: solo se compara con el hash guardado.
  password: z
    .string({ error: 'La contraseña es obligatoria' })
    .min(1, { error: 'La contraseña es obligatoria' })
    .max(128, { error: 'La contraseña no puede superar los 128 caracteres' }),
});

export type SignUpInput = z.infer<typeof signUpSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
