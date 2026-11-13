import { Injectable } from '@nestjs/common';
import { AuthenticationStorage, type MfaStore, type TotpRecord } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Almacena el segundo factor (TOTP) de @nestjs/authentication en PostgreSQL.
 * saveTotp, claimTotpStep, consumeRecoveryCode y recordMfaFailure son escrituras atómicas:
 * impiden aceptar dos veces un código y que una ráfaga de intentos supere el bloqueo.
 */
@Injectable()
export class PrismaMfaStore implements MfaStore {
  constructor(
    private readonly prisma: PrismaService,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ mfa: this });
  }

  async getTotp(userId: string): Promise<TotpRecord | undefined> {
    const row = await this.prisma.mfaAuthenticator.findUnique({ where: { userId } });
    if (!row) {
      return undefined;
    }
    return {
      secret: row.secret,
      confirmed: row.confirmed,
      ...(row.pendingSecret !== null && { pendingSecret: row.pendingSecret }),
      ...(row.lastUsedStep !== null && { lastUsedStep: row.lastUsedStep }),
    };
  }

  async saveTotp(userId: string, record: TotpRecord | null): Promise<void> {
    if (record === null) {
      await this.prisma.mfaAuthenticator.deleteMany({ where: { userId } });
      return;
    }
    // Un solo upsert. GREATEST conserva el mayor lastUsedStep: un registro leído antes de un
    // claimTotpStep concurrente no puede reabrir el paso que este reclamó.
    await this.prisma.$executeRaw`
      INSERT INTO mfa_authenticators (user_id, secret, confirmed, pending_secret, last_used_step, updated_at)
      VALUES (${userId}, ${record.secret}, ${record.confirmed}, ${record.pendingSecret ?? null},
              ${record.lastUsedStep ?? null}::integer, now())
      ON CONFLICT (user_id) DO UPDATE SET
        secret = EXCLUDED.secret,
        confirmed = EXCLUDED.confirmed,
        pending_secret = EXCLUDED.pending_secret,
        last_used_step = GREATEST(mfa_authenticators.last_used_step, EXCLUDED.last_used_step),
        updated_at = now()`;
  }

  async claimTotpStep(userId: string, step: number): Promise<boolean> {
    const { count } = await this.prisma.mfaAuthenticator.updateMany({
      where: { userId, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
      data: { lastUsedStep: step },
    });
    return count === 1;
  }

  async saveRecoveryCodes(userId: string, hashes: string[]): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
      this.prisma.mfaRecoveryCode.createMany({ data: hashes.map((hash) => ({ userId, hash })) }),
    ]);
  }

  async consumeRecoveryCode(userId: string, hash: string): Promise<boolean> {
    const { count } = await this.prisma.mfaRecoveryCode.deleteMany({ where: { userId, hash } });
    return count === 1;
  }

  countRecoveryCodes(userId: string): Promise<number> {
    return this.prisma.mfaRecoveryCode.count({ where: { userId } });
  }

  async recordMfaFailure(userId: string, windowMs: number, now: number): Promise<number> {
    // Registrar primero y contar después, en sentencias separadas visibles de inmediato.
    await this.prisma.mfaFailure.create({ data: { userId, at: new Date(now) } });
    await this.prisma.mfaFailure.deleteMany({ where: { userId, at: { lte: new Date(now - windowMs) } } });
    return this.countMfaFailures(userId, windowMs, now);
  }

  countMfaFailures(userId: string, windowMs: number, now: number): Promise<number> {
    return this.prisma.mfaFailure.count({ where: { userId, at: { gt: new Date(now - windowMs) } } });
  }

  async clearMfaFailures(userId: string): Promise<void> {
    await this.prisma.mfaFailure.deleteMany({ where: { userId } });
  }
}
