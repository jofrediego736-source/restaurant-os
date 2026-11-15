import { Injectable } from '@nestjs/common';
import { effectivePermissions } from '../access-control/permissions.js';
import type { Tenant } from '../access-control/tenant.js';
import { auditDiff } from '../audit/audit-diff.js';
import { AuditService } from '../audit/audit.service.js';
import { conflict } from '../common/errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateOrganizationInput } from './organizations.schemas.js';

const EDITABLE_FIELDS = ['name', 'timezone', 'currency'] as const;

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Datos del local y el rol y los permisos del usuario en él. */
  describe(tenant: Tenant, organization = tenant.organization) {
    const { role } = tenant;
    return {
      ...organization,
      role: { id: role.id, name: role.name, isSystem: role.isSystem },
      permissions: effectivePermissions(role),
    };
  }

  /** Actualiza la configuración del local y audita los campos que cambiaron. */
  async update(tenant: Tenant, input: UpdateOrganizationInput, actorUserId: string, ipAddress?: string) {
    const organization = await this.prisma.$transaction(async (tx) => {
      const before = await tx.organization.findUniqueOrThrow({ where: { id: tenant.organizationId } });
      // Los montos se guardan como enteros en la moneda del local (pesos, sin decimales): cambiarla
      // no convierte nada y descuadraría precios, pagos y caja. Se habilitará con soporte real.
      if (input.currency !== undefined && input.currency !== before.currency) {
        throw conflict(
          'CURRENCY_CHANGE_NOT_SUPPORTED',
          `Por ahora la moneda del local no se puede cambiar: todos los montos están en ${before.currency}`,
        );
      }
      const after = await tx.organization.update({ where: { id: tenant.organizationId }, data: input });
      const changes = auditDiff(before, after, EDITABLE_FIELDS);
      if (changes) {
        await this.audit.record(
          {
            action: 'organization.updated',
            organizationId: tenant.organizationId,
            actorUserId,
            entityType: 'organization',
            entityId: tenant.organizationId,
            changes,
            ipAddress,
          },
          tx,
        );
      }
      return after;
    });
    return this.describe(tenant, {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      status: organization.status,
      timezone: organization.timezone,
      currency: organization.currency,
    });
  }
}
