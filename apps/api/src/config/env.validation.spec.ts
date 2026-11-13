import { validateEnv } from './env.validation.js';

const VALID_URL = 'postgresql://user:secret-value@localhost:5432/db?schema=public';

describe('validateEnv', () => {
  it('acepta una configuración válida con valores por defecto (development, puerto 3000)', () => {
    expect(validateEnv({ DATABASE_URL: VALID_URL })).toEqual({
      NODE_ENV: 'development',
      DATABASE_URL: VALID_URL,
      PORT: 3000,
    });
  });

  it('acepta NODE_ENV válido y rechaza uno desconocido', () => {
    expect(validateEnv({ DATABASE_URL: VALID_URL, NODE_ENV: 'production' }).NODE_ENV).toBe('production');
    expect(() => validateEnv({ DATABASE_URL: VALID_URL, NODE_ENV: 'staging' })).toThrow('NODE_ENV');
  });

  it('convierte PORT a número', () => {
    expect(validateEnv({ DATABASE_URL: VALID_URL, PORT: '3001' }).PORT).toBe(3001);
  });

  it('falla si falta DATABASE_URL', () => {
    expect(() => validateEnv({})).toThrow('DATABASE_URL es obligatoria');
  });

  it('falla si DATABASE_URL no es de PostgreSQL', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      'DATABASE_URL debe comenzar con postgresql://',
    );
  });

  it('falla si PORT no es válido', () => {
    expect(() => validateEnv({ DATABASE_URL: VALID_URL, PORT: 'abc' })).toThrow('PORT');
    expect(() => validateEnv({ DATABASE_URL: VALID_URL, PORT: '70000' })).toThrow('PORT');
  });

  it('no incluye valores secretos en el mensaje de error', () => {
    expect(() => validateEnv({ DATABASE_URL: VALID_URL, PORT: 'abc' })).not.toThrow(
      /secret-value/,
    );
  });
});
