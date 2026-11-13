import { Body, Controller, Get, Ip, Patch, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import { updateOrganizationSchema, type UpdateOrganizationInput } from './organizations.schemas.js';
import { OrganizationsService } from './organizations.service.js';

@Controller('orgs/:organizationId')
@UseGuards(OrganizationGuard)
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  /** Datos del local y el rol y los permisos del usuario en él. */
  @Get()
  get(@CurrentTenant() tenant: Tenant) {
    return this.organizations.describe(tenant);
  }

  /** Cambia el nombre, la zona horaria o la moneda del local. */
  @Patch()
  @RequirePermission(PERMISSIONS.ORGANIZATION_MANAGE)
  update(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateOrganizationSchema }) body: UpdateOrganizationInput,
    @Ip() ip: string,
  ) {
    return this.organizations.update(tenant, body, user.id, ip);
  }
}
