import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Ip, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { ALL_PERMISSIONS, PERMISSION_DESCRIPTIONS, PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import { createRoleSchema, updateRoleSchema, type CreateRoleInput, type UpdateRoleInput } from './roles.schemas.js';
import { RolesService } from './roles.service.js';

@Controller('orgs/:organizationId')
@UseGuards(OrganizationGuard)
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** Catálogo de permisos del sistema, con su descripción. */
  @Get('permissions')
  permissions() {
    return ALL_PERMISSIONS.map((key) => ({ key, description: PERMISSION_DESCRIPTIONS[key] }));
  }

  @Get('roles')
  list(@CurrentTenant() tenant: Tenant) {
    return this.roles.list(tenant);
  }

  @Post('roles')
  @RequirePermission(PERMISSIONS.ROLES_MANAGE)
  create(@CurrentTenant() tenant: Tenant, @Body({ schema: createRoleSchema }) body: CreateRoleInput, @Ip() ip: string) {
    return this.roles.create(tenant, body, ip);
  }

  @Patch('roles/:roleId')
  @RequirePermission(PERMISSIONS.ROLES_MANAGE)
  update(
    @CurrentTenant() tenant: Tenant,
    @Param('roleId') roleId: string,
    @Body({ schema: updateRoleSchema }) body: UpdateRoleInput,
    @Ip() ip: string,
  ) {
    return this.roles.update(tenant, roleId, body, ip);
  }

  @Delete('roles/:roleId')
  @RequirePermission(PERMISSIONS.ROLES_MANAGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentTenant() tenant: Tenant, @Param('roleId') roleId: string, @Ip() ip: string): Promise<void> {
    await this.roles.remove(tenant, roleId, ip);
  }
}
