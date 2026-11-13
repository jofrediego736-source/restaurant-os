import { generateToken, hashToken } from './tokens.js';

describe('tokens', () => {
  it('genera tokens distintos de 43 caracteres aptos para URL', () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('el hash es estable y distinto del token', () => {
    const token = generateToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toBe(token);
  });
});
