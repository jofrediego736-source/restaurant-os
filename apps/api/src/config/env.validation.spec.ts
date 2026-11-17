import { validateEnv } from './env.validation.js';

const VALID_URL = 'postgresql://user:secret-value@localhost:5432/db?schema=public';
const MFA_KEY = 'k'.repeat(32);
/** Configuración mínima válida, con los cambios del caso. */
const env = (overrides: Record<string, unknown> = {}) => ({
  DATABASE_URL: VALID_URL,
  MFA_ENCRYPTION_KEY: MFA_KEY,
  ...overrides,
});

describe('validateEnv', () => {
  it('acepta una configuración válida con valores por defecto (development, puerto 3000)', () => {
    expect(validateEnv(env())).toEqual({
      NODE_ENV: 'development',
      DATABASE_URL: VALID_URL,
      PORT: 3000,
      MFA_ENCRYPTION_KEY: MFA_KEY,
      WEB_ORIGIN: [],
      REGISTRATION_MODE: 'open',
      BACKUP_STATUS_FILE: undefined,
      TRUST_PROXY: 0,
    });
  });

  it('acepta NODE_ENV válido y rechaza uno desconocido', () => {
    expect(validateEnv(env({ NODE_ENV: 'production' })).NODE_ENV).toBe('production');
    expect(() => validateEnv(env({ NODE_ENV: 'staging' }))).toThrow('NODE_ENV');
  });

  it('convierte PORT a número', () => {
    expect(validateEnv(env({ PORT: '3001' })).PORT).toBe(3001);
  });

  it('falla si falta DATABASE_URL', () => {
    expect(() => validateEnv({ MFA_ENCRYPTION_KEY: MFA_KEY })).toThrow('DATABASE_URL es obligatoria');
  });

  it('falla si DATABASE_URL no es de PostgreSQL', () => {
    expect(() => validateEnv(env({ DATABASE_URL: 'mysql://localhost/db' }))).toThrow(
      'DATABASE_URL debe comenzar con postgresql://',
    );
  });

  it('falla si PORT no es válido', () => {
    expect(() => validateEnv(env({ PORT: 'abc' }))).toThrow('PORT');
    expect(() => validateEnv(env({ PORT: '70000' }))).toThrow('PORT');
  });

  it('no incluye valores secretos en el mensaje de error', () => {
    expect(() => validateEnv(env({ PORT: 'abc' }))).not.toThrow(
      /secret-value/,
    );
  });

  it('exige MFA_ENCRYPTION_KEY de al menos 32 caracteres, sin mostrarla en el error', () => {
    expect(() => validateEnv({ DATABASE_URL: VALID_URL })).toThrow('MFA_ENCRYPTION_KEY es obligatoria');
    const short = 'llave-corta-secreta';
    expect(() => validateEnv(env({ MFA_ENCRYPTION_KEY: short }))).toThrow('al menos 32 caracteres');
    expect(() => validateEnv(env({ MFA_ENCRYPTION_KEY: short }))).not.toThrow(short);
  });

  it('WEB_ORIGIN es opcional, acepta varios orígenes separados por coma y rechaza rutas', () => {
    expect(validateEnv(env({ WEB_ORIGIN: 'http://localhost:3000' })).WEB_ORIGIN).toEqual(['http://localhost:3000']);
    expect(validateEnv(env({ WEB_ORIGIN: 'https://192.168.1.10, https://caja.local' })).WEB_ORIGIN).toEqual([
      'https://192.168.1.10',
      'https://caja.local',
    ]);
    expect(validateEnv(env({ WEB_ORIGIN: '' })).WEB_ORIGIN).toEqual([]);
    expect(() => validateEnv(env({ WEB_ORIGIN: 'http://localhost:3000/panel' }))).toThrow('WEB_ORIGIN');
    expect(() => validateEnv(env({ WEB_ORIGIN: 'https://192.168.1.10,localhost:3000' }))).toThrow('WEB_ORIGIN');
  });

  it('REGISTRATION_MODE es "open" por defecto, acepta "single" y rechaza otros', () => {
    expect(validateEnv(env({ REGISTRATION_MODE: 'single' })).REGISTRATION_MODE).toBe('single');
    expect(() => validateEnv(env({ REGISTRATION_MODE: 'cerrado' }))).toThrow('REGISTRATION_MODE');
  });

  it('TRUST_PROXY es un entero entre 0 y 5, 0 por defecto', () => {
    expect(validateEnv(env({ TRUST_PROXY: '1' })).TRUST_PROXY).toBe(1);
    expect(() => validateEnv(env({ TRUST_PROXY: '-1' }))).toThrow('TRUST_PROXY');
    expect(() => validateEnv(env({ TRUST_PROXY: 'si' }))).toThrow('TRUST_PROXY');
  });
});
