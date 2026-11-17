import { randomBytes } from 'node:crypto';
import { InvalidBackupError, packBundle, unpackBundle } from './backup-bundle.js';
import { DecryptionError, decryptBackup, encryptBackup } from './backup-crypto.js';

// Parámetros bajos de scrypt solo para que las pruebas sean rápidas (los respaldos usan 2^17).
const FAST = { log2N: 14, r: 8, p: 1 };
const PASS = 'una frase larga de respaldo';

describe('paquete de respaldo', () => {
  const dump = randomBytes(5000);

  it('guarda la base de datos y la llave del segundo factor, y las recupera intactas', () => {
    const { header, dump: restored } = unpackBundle(packBundle(dump, 'llave-mfa', new Date('2026-11-17T19:00:00Z')));
    expect(restored.equals(dump)).toBe(true);
    expect(header).toMatchObject({ format: 1, mfaKey: 'llave-mfa', createdAt: '2026-11-17T19:00:00.000Z', dumpBytes: 5000 });
  });

  it('detecta un archivo dañado, truncado o que no es un respaldo', () => {
    const bundle = packBundle(dump, 'llave-mfa');
    const damaged = Buffer.from(bundle);
    damaged[damaged.length - 1] ^= 0xff;
    expect(() => unpackBundle(damaged)).toThrow(InvalidBackupError);
    expect(() => unpackBundle(bundle.subarray(0, bundle.length - 10))).toThrow(InvalidBackupError);
    expect(() => unpackBundle(Buffer.from('hola'))).toThrow(InvalidBackupError);
  });
});

describe('cifrado de respaldos', () => {
  const plain = randomBytes(3000);

  it('cifra y descifra con la contraseña correcta; dos cifrados del mismo archivo difieren', () => {
    const first = encryptBackup(plain, PASS, FAST);
    expect(decryptBackup(first, PASS).equals(plain)).toBe(true);
    expect(first.equals(encryptBackup(plain, PASS, FAST))).toBe(false); // Sal e iv aleatorios.
    expect(first.includes(plain.subarray(0, 32))).toBe(false);
  });

  it('rechaza una contraseña incorrecta y un archivo alterado (contenido o encabezado)', () => {
    const encrypted = encryptBackup(plain, PASS, FAST);
    expect(() => decryptBackup(encrypted, 'otra frase cualquiera')).toThrow(DecryptionError);
    const body = Buffer.from(encrypted);
    body[40] ^= 0x01;
    expect(() => decryptBackup(body, PASS)).toThrow(DecryptionError);
    const header = Buffer.from(encrypted);
    header[12] ^= 0x01; // Un byte de la sal.
    expect(() => decryptBackup(header, PASS)).toThrow(DecryptionError);
  });

  it('exige una contraseña de al menos 10 caracteres y rechaza parámetros absurdos', () => {
    expect(() => encryptBackup(plain, 'corta', FAST)).toThrow('10 caracteres');
    const encrypted = encryptBackup(plain, PASS, FAST);
    encrypted[8] = 30; // log2(N) = 30: pediría gigabytes de memoria.
    expect(() => decryptBackup(encrypted, PASS)).toThrow('parámetros inválidos');
  });
});
