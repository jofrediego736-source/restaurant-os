import { signInSchema, signUpSchema } from './auth.schemas.js';

const valid = {
  organizationName: 'Sushi Tokio',
  slug: 'sushi-tokio',
  name: 'Diego',
  email: 'diego@example.com',
  password: 'una-clave-bien-larga',
};

describe('signUpSchema', () => {
  it('acepta datos válidos', () => {
    expect(signUpSchema.safeParse(valid).success).toBe(true);
  });

  it('normaliza el email y el slug (espacios y mayúsculas)', () => {
    const result = signUpSchema.parse({ ...valid, email: '  Diego@Example.COM ', slug: ' Sushi-Tokio ' });
    expect(result.email).toBe('diego@example.com');
    expect(result.slug).toBe('sushi-tokio');
  });

  it('rechaza contraseñas de menos de 12 o más de 128 caracteres', () => {
    expect(signUpSchema.safeParse({ ...valid, password: 'corta' }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...valid, password: 'x'.repeat(129) }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...valid, password: 'x'.repeat(12) }).success).toBe(true);
  });

  it('rechaza slugs con caracteres no permitidos o de largo inválido', () => {
    for (const slug of ['ab', 'sushi tokio', 'sushi_tokio', '-sushi', 'sushi-', 'súshi', 'a'.repeat(61)]) {
      expect(signUpSchema.safeParse({ ...valid, slug }).success).toBe(false);
    }
  });

  it('rechaza emails inválidos y campos vacíos', () => {
    expect(signUpSchema.safeParse({ ...valid, email: 'no-es-email' }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...valid, name: '   ' }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...valid, organizationName: '' }).success).toBe(false);
  });

  it('ignora campos no declarados', () => {
    const result = signUpSchema.parse({ ...valid, isSystem: true });
    expect(result).not.toHaveProperty('isSystem');
  });
});

describe('signInSchema', () => {
  it('no exige el mínimo de 12 caracteres (solo compara con el hash guardado)', () => {
    expect(signInSchema.safeParse({ email: 'a@b.co', password: 'corta' }).success).toBe(true);
  });

  it('rechaza contraseña vacía o demasiado larga', () => {
    expect(signInSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
    expect(signInSchema.safeParse({ email: 'a@b.co', password: 'x'.repeat(129) }).success).toBe(false);
  });
});
