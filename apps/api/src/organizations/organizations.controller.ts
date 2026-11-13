import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { effectivePermissions } from '../access-control/permissions.js';
import type { Tenant } from '../access-control/tenant.js';

@Controller('orgs/:organizationId')
@UseGuards(OrganizationGuard)
export class OrganizationsController {
  /** Datos del local y el rol y los permisos del usuario en él. */
  @Get()
  get(@CurrentTenant() tenant: Tenant) {
    const { role } = tenant;
    return {
      ...tenant.organization,
      role: { id: role.id, name: role.name, isSystem: role.isSystem },
      permissions: effectivePermissions(role),
    };
  }
}
