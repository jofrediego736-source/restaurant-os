import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { conflict } from '../common/errors.js';
import { isUuid } from '../common/uuid.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ListOrganizationsQuery, UpdateOrganizationStatusInput } from './platform.schemas.js';

const NOT_FOUND = 'Local no encontrado';

/** Solo metadatos del local: nunca pedidos, clientes, ventas ni otros datos del negocio. */
const ORGANIZATION_SUMMARY = {
  id: true,
  name: true,
  slug: true,
  status: true,
  timezone: true,
  currency: true,
  createdAt: true,
  _count: { select: { memberships: true, branches: true } },
} as const;

@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Locales del SaaS, del más nuevo al más antiguo, paginados por cursor (`before` = id). */
  async listOrganizations({ search, status, limit, before }: ListOrganizationsQuery) {
    const rows = await this.prisma.organization.findMany({
      where: {
        ...(status && { status }),
        ...(before && { id: { lt: before } }),
        ...(search && {
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { slug: { contains: search, mode: 'insensitive' as const } },
          ],
        }),
      },
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: ORGANIZATION_SUMMARY,
    });
    const items = rows.slice(0, limit).map(toSummary);
    return { items, nextCursor: rows.length > limit ? items.at(-1)?.id ?? null : null };
  }

  /** Detalle de un local, con el contacto de sus Dueños (para soporte). */
  async getOrganization(organizationId: string) {
    if (!isUuid(organizationId)) {
      throw new NotFoundException(NOT_FOUND);
    }
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: {
        ...ORGANIZATION_SUMMARY,
        memberships: {
          where: { role: { isSystem: true } },
          select: { status: true, user: { select: { id: true, name: true, email: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!organization) {
      throw new NotFoundException(NOT_FOUND);
    }
    const { memberships, ...rest } = organization;
    return {
      ...toSummary(rest),
      owners: memberships.map(({ status, user }) => ({ ...user, membershipStatus: status })),
    };
  }

  /** Suspende o reactiva un local. Queda en la auditoría del propio local, con el motivo. */
  async updateStatus(
    organizationId: string,
    { status, reason }: UpdateOrganizationStatusInput,
    actorUserId: string,
    ipAddress: string,
  ) {
    if (!isUuid(organizationId)) {
      throw new NotFoundException(NOT_FOUND);
    }
    await this.prisma.$transaction(async (tx) => {
      // Cambio condicional: dos peticiones simultáneas no pueden registrar el mismo cambio dos veces.
      const { count } = await tx.organization.updateMany({
        where: { id: organizationId, status: { not: status } },
        data: { status },
      });
      if (count === 0) {
        const exists = await tx.organization.count({ where: { id: organizationId } });
        if (!exists) {
          throw new NotFoundException(NOT_FOUND);
        }
        throw conflict(
          'ORGANIZATION_STATUS_UNCHANGED',
          status === 'SUSPENDED' ? 'El local ya está suspendido' : 'El local ya está activo',
        );
      }
      await this.audit.record(
        {
          action: status === 'SUSPENDED' ? 'organization.suspended' : 'organization.reactivated',
          organizationId,
          actorUserId,
          entityType: 'organization',
          entityId: organizationId,
          changes: {
            before: { status: status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED' },
            after: { status, reason },
          },
          ipAddress,
        },
        tx,
      );
    });
    return this.getOrganization(organizationId);
  }
}

function toSummary<T extends { _count: { memberships: number; branches: number } }>({ _count, ...organization }: T) {
  return { ...organization, memberCount: _count.memberships, branchCount: _count.branches };
}
