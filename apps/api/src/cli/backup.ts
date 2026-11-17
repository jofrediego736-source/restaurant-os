import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { packBundle, unpackBundle } from '../backup/backup-bundle.js';
import { decryptBackup, encryptBackup } from '../backup/backup-crypto.js';

/**
 * Herramienta de respaldos que usan los scripts del PC del local (deploy/windows), dentro del
 * contenedor de la API. No se conecta a la base de datos: trabaja sobre archivos.
 *
 *   node dist/cli/backup.js pack    --dump <archivo.dump> --out <archivo.respaldo>
 *   node dist/cli/backup.js encrypt --in <archivo.respaldo> --out <archivo.respaldo-cifrado>
 *   node dist/cli/backup.js decrypt --in <archivo.respaldo-cifrado> --out <archivo.respaldo>
 *   node dist/cli/backup.js unpack  --in <archivo.respaldo> --dump <archivo.dump>
 *
 * encrypt y decrypt leen la contraseña de respaldos de la entrada estándar (nunca como argumento:
 * quedaría visible en la lista de procesos). pack toma la llave del segundo factor de
 * MFA_ENCRYPTION_KEY; unpack imprime en JSON la fecha y la llave guardadas en el respaldo.
 */
const USAGE = 'Uso: backup.js pack|encrypt|decrypt|unpack (ver el comentario de src/cli/backup.ts)';

function option(args: string[], name: string): string {
  const index = args.indexOf(`--${name}`);
  const value = index === -1 ? undefined : args[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`Falta --${name}. ${USAGE}`);
  }
  return value;
}

/** Escribe primero un temporal y luego lo renombra: un corte a medias no deja un archivo roto. */
function writeAtomic(path: string, data: Buffer): void {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, data, { mode: 0o600 });
  renameSync(temporary, path);
}

function readPassphrase(): string {
  const passphrase = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  if (passphrase === '') {
    throw new Error('Falta la contraseña de respaldos (se lee de la entrada estándar)');
  }
  return passphrase;
}

function main(): void {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case 'pack': {
      const mfaKey = process.env.MFA_ENCRYPTION_KEY;
      if (!mfaKey) {
        throw new Error('Falta MFA_ENCRYPTION_KEY en el entorno');
      }
      const out = option(args, 'out');
      writeAtomic(out, packBundle(readFileSync(option(args, 'dump')), mfaKey));
      // Verificación inmediata: se relee el archivo escrito.
      unpackBundle(readFileSync(out));
      break;
    }
    case 'encrypt': {
      const plain = readFileSync(option(args, 'in'));
      unpackBundle(plain); // Solo se cifra un respaldo válido.
      writeAtomic(option(args, 'out'), encryptBackup(plain, readPassphrase()));
      break;
    }
    case 'decrypt': {
      const plain = decryptBackup(readFileSync(option(args, 'in')), readPassphrase());
      unpackBundle(plain);
      writeAtomic(option(args, 'out'), plain);
      break;
    }
    case 'unpack': {
      const { header, dump } = unpackBundle(readFileSync(option(args, 'in')));
      writeAtomic(option(args, 'dump'), dump);
      process.stdout.write(`${JSON.stringify({ createdAt: header.createdAt, mfaKey: header.mfaKey })}\n`);
      break;
    }
    default:
      throw new Error(USAGE);
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
