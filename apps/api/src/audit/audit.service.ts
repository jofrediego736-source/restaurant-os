import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { dayRange } from '../orders/business-date.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AUDIT_AREA_PREFIXES, type ListAuditLogsQuery } from './audit.schemas.js';

/** Acciones auditadas. Se agregan aquí a medida que cada módulo registra las suyas. */
export type AuditAction =
  | 'organization.created'
  | 'organization.updated'
  | 'organization.suspended'
  | 'organization.reactivated'
  | 'branch.created'
  | 'branch.updated'
  | 'category.created'
  | 'category.updated'
  | 'category.deleted'
  | 'categories.reordered'
  | 'product.created'
  | 'product.updated'
  | 'product.deleted'
  | 'products.reordered'
  | 'product.modifier_groups_updated'
  | 'modifier_group.created'
  | 'modifier_group.updated'
  | 'modifier_group.deleted'
  | 'modifier_option.created'
  | 'modifier_option.updated'
  | 'modifier_option.deleted'
  | 'modifier_options.reordered'
  | 'branch_product.updated'
  | 'branch_modifier_option.updated'
  | 'order.created'
  | 'order.status_changed'
  | 'order.cancelled'
  | 'payment.recorded'
  | 'payment.voided'
  | 'payment_method.created'
  | 'payment_method.updated'
  | 'payment_method.deleted'
  | 'payment_methods.reordered'
  | 'cash_register.created'
  | 'cash_register.updated'
  | 'cash_session.opened'
  | 'cash_session.closed'
  | 'cash_movement.recorded'
  | 'role.created'
  | 'role.updated'
  | 'role.deleted'
  | 'member.updated'
  | 'member.invited'
  | 'invitation.revoked'
  | 'invitation.accepted'
  | 'auth.signed_in'
  | 'auth.signed_out'
  | 'auth.signed_out_everywhere'
  | 'auth.mfa_enabled'
  | 'auth.mfa_disabled'
  | 'auth.mfa_recovery_codes_regenerated'
  | 'auth.mfa_recovery_code_used'
  | 'platform.admin_granted'
  | 'platform.admin_revoked';

export type AuditEntry = {
  action: AuditAction;
  organizationId?: string | null;
  actorUserId?: string | null;
  entityType?: string;
  entityId?: string;
  changes?: { before?: Record<string, unknown>; after?: Record<string, unknown> };
  ipAddress?: string | null;
};

/** Claves que nunca se guardan en la auditoría, en cualquier nivel del objeto. */
const SENSITIVE_KEY = /password|hash|token|secret/i;

/** Copia del objeto sin las claves sensibles (contraseñas, hashes, tokens, secretos). */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redact);
  }
  if (typeof value === 'object' && value !== null && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !SENSITIVE_KEY.test(key))
        .map(([key, nested]) => [key, redact(nested)]),
    );
  }
  return value;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registra un evento. Dentro de una transacción, pasar su cliente (`tx`):
   * si la transacción se revierte, el registro también.
   */
  async record(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? this.prisma;
    await client.auditLog.create({
      data: {
        action: entry.action,
        organizationId: entry.organizationId ?? null,
        actorUserId: entry.actorUserId ?? null,
        entityType: entry.entityType ?? null,
        entityId: entry.entityId ?? null,
        ipAddress: entry.ipAddress?.slice(0, 45) ?? null,
        ...(entry.changes && { changes: redact(entry.changes) as Prisma.InputJsonObject }),
      },
    });
  }

  /** Actividad de un local, de la más reciente a la más antigua, paginada por cursor (`before` = id). */
  async list(organizationId: string, timeZone: string, { limit, before, area, actorUserId, date }: ListAuditLogsQuery) {
    const day = date ? dayRange(date, timeZone) : null;
    const rows = await this.prisma.auditLog.findMany({
      where: {
        organizationId,
        ...(before && { id: { lt: before } }),
        ...(area && { OR: AUDIT_AREA_PREFIXES[area].map((prefix) => ({ action: { startsWith: prefix } })) }),
        ...(actorUserId && { actorUserId }),
        ...(day && { createdAt: { gte: day.start, lt: day.end } }),
      },
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        changes: true,
        ipAddress: true,
        createdAt: true,
        actor: { select: { id: true, name: true } },
      },
    });
    const items = rows.slice(0, limit);
    return {
      items,
      nextCursor: rows.length > limit ? items.at(-1)?.id ?? null : null,
    };
  }
}
