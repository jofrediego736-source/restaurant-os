import { Injectable } from '@nestjs/common';
import { AuthenticationStorage, type SessionRecord, type SessionStore } from '@nestjs/authentication';
import type { Prisma, Session } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Almacena las sesiones de @nestjs/authentication en PostgreSQL.
 * Las operaciones que deciden "quién gana" (touch y delete) son una sola sentencia
 * condicional, como exige el contrato del paquete, para resistir peticiones concurrentes.
 */
@Injectable()
export class PrismaSessionStore implements SessionStore {
  constructor(
    private readonly prisma: PrismaService,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this });
  }

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const row = await this.prisma.session.findUnique({ where: { id } });
    return row ? toRecord(row) : undefined;
  }

  async createSession(record: SessionRecord): Promise<void> {
    // Elimina las sesiones vencidas (según el reloj de la nueva sesión) para que la tabla no crezca sin límite.
    await this.prisma.session.deleteMany({ where: { expiresAt: { lte: record.lastActiveAt } } });
    await this.prisma.session.create({
      data: {
        id: record.id,
        userId: record.userId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        lastActiveAt: record.lastActiveAt,
        ...(record.mfa !== undefined && { mfa: record.mfa }),
        ...(record.metadata !== undefined && { metadata: record.metadata as Prisma.InputJsonObject }),
      },
    });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    // Solo si la sesión existe y solo hacia adelante: nunca revive una sesión borrada.
    await this.prisma.session.updateMany({
      where: { id, lastActiveAt: { lt: lastActiveAt } },
      data: { lastActiveAt },
    });
  }

  async deleteSession(id: string): Promise<boolean> {
    const { count } = await this.prisma.session.deleteMany({ where: { id } });
    return count === 1;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.prisma.session.findMany({ where: { userId } });
    return rows.map(toRecord);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { userId } });
  }
}

/** Los campos opcionales vuelven ausentes (no `null`), como exige el contrato. */
function toRecord(row: Session): SessionRecord {
  return {
    id: row.id,
    userId: row.userId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastActiveAt: row.lastActiveAt,
    ...(row.mfa !== null && { mfa: row.mfa as NonNullable<SessionRecord['mfa']> }),
    ...(row.metadata !== null && { metadata: row.metadata as Record<string, unknown> }),
  };
}
