import { Body, Controller, Get, Ip, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  createBranchSchema,
  updateBranchSchema,
  type CreateBranchInput,
  type UpdateBranchInput,
} from './branches.schemas.js';
import { BranchesService } from './branches.service.js';

@Controller('orgs/:organizationId/branches')
@UseGuards(OrganizationGuard)
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  /** Sucursales a las que el usuario tiene acceso. */
  @Get()
  list(@CurrentTenant() tenant: Tenant) {
    return this.branches.list(tenant);
  }

  @Post()
  @RequirePermission(PERMISSIONS.BRANCHES_MANAGE)
  create(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Body({ schema: createBranchSchema }) body: CreateBranchInput,
    @Ip() ip: string,
  ) {
    return this.branches.create(tenant, body, user.id, ip);
  }

  @Get(':branchId')
  get(@CurrentTenant() tenant: Tenant, @Param('branchId') branchId: string) {
    return this.branches.get(tenant, branchId);
  }

  /** Edita la sucursal, pausa o reanuda sus pedidos, o la archiva (isActive: false). */
  @Patch(':branchId')
  @RequirePermission(PERMISSIONS.BRANCHES_MANAGE)
  update(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Body({ schema: updateBranchSchema }) body: UpdateBranchInput,
    @Ip() ip: string,
  ) {
    return this.branches.update(tenant, branchId, body, user.id, ip);
  }
}
