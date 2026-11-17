import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readBackupStatus } from './backup-status.js';

describe('readBackupStatus', () => {
  const dir = mkdtempSync(join(tmpdir(), 'respaldos-'));
  const now = new Date('2026-11-17T20:00:00Z');

  it('sin archivo configurado (desarrollo), los respaldos no están activos', async () => {
    expect(await readBackupStatus(undefined, now)).toEqual({ enabled: false });
  });

  it('sin respaldos todavía (o archivo ilegible): alerta', async () => {
    const missing = await readBackupStatus(join(dir, 'no-existe.json'), now);
    expect(missing).toMatchObject({ enabled: true, lastBackupAt: null, stale: true });
    writeFileSync(join(dir, 'roto.json'), '{ a medias');
    expect(await readBackupStatus(join(dir, 'roto.json'), now)).toMatchObject({ lastBackupAt: null, stale: true });
  });

  it('respaldo reciente: sin alerta; de hace más de 2 días: alerta', async () => {
    const file = join(dir, 'estado.json');
    writeFileSync(file, JSON.stringify({ lastBackupAt: '2026-11-17T19:00:05Z', driveEnabled: true, lastDriveCopyAt: '2026-11-17T19:00:09Z', extra: 'x' }));
    expect(await readBackupStatus(file, now)).toEqual({
      enabled: true,
      lastBackupAt: '2026-11-17T19:00:05.000Z',
      driveEnabled: true,
      lastDriveCopyAt: '2026-11-17T19:00:09.000Z',
      lastError: null,
      lastErrorAt: null,
      stale: false,
    });
    writeFileSync(file, JSON.stringify({ lastBackupAt: '2026-11-15T10:00:00Z', lastError: 'Docker no respondió', lastErrorAt: '2026-11-17T19:00:00Z' }));
    expect(await readBackupStatus(file, now)).toMatchObject({ stale: true, lastError: 'Docker no respondió', driveEnabled: false });
  });
});
