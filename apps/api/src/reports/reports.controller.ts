import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import { salesReportQuery, type SalesReportQuery } from './reports.schemas.js';
import { ReportsService } from './reports.service.js';

@Controller('orgs/:organizationId/reports')
@UseGuards(OrganizationGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Ventas, cobros, productos, horas, sucursales y caja de un rango de días (máximo 92). */
  @Get('sales')
  @RequirePermission(PERMISSIONS.REPORTS_VIEW)
  sales(@CurrentTenant() tenant: Tenant, @Query({ schema: salesReportQuery }) query: SalesReportQuery) {
    return this.reports.sales(tenant, query);
  }
}
