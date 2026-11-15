import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import { listAuditLogsQuery, type ListAuditLogsQuery } from './audit.schemas.js';
import { AuditService } from './audit.service.js';

@Controller('orgs/:organizationId/audit-logs')
@UseGuards(OrganizationGuard)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  /** Registro de actividad del local, con filtros por área, persona y día. */
  @Get()
  @RequirePermission(PERMISSIONS.AUDIT_VIEW)
  list(@CurrentTenant() tenant: Tenant, @Query({ schema: listAuditLogsQuery }) query: ListAuditLogsQuery) {
    return this.audit.list(tenant.organizationId, tenant.organization.timezone, query);
  }
}
