import { redact } from './audit.service.js';

describe('redact', () => {
  it('elimina contraseñas, hashes, tokens y secretos en cualquier nivel', () => {
    const result = redact({
      after: {
        name: 'Sushi Tokio',
        password: 'una-clave',
        passwordHash: 'scrypt$...',
        nested: { apiToken: 'x', clientSecret: 'y', email: 'a@b.co' },
        list: [{ refreshToken: 'z', label: 'ok' }],
      },
    });
    expect(result).toEqual({
      after: { name: 'Sushi Tokio', nested: { email: 'a@b.co' }, list: [{ label: 'ok' }] },
    });
  });

  it('no altera valores simples ni fechas', () => {
    const date = new Date('2026-11-13T00:00:00Z');
    expect(redact({ when: date, count: 3, flag: false })).toEqual({ when: date, count: 3, flag: false });
  });
});
