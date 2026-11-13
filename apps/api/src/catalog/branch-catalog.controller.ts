import { Body, Controller, Get, Ip, Param, Patch, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import { BranchCatalogService } from './branch-catalog.service.js';
import {
  updateBranchOptionSchema,
  updateBranchProductSchema,
  type UpdateBranchOptionInput,
  type UpdateBranchProductInput,
} from './catalog.schemas.js';

/**
 * Catálogo de una sucursal: precio propio y agotados. Solo para quien tiene acceso a la sucursal.
 * Los permisos se comprueban en el servicio según lo que cambia: el precio exige catalog.manage y
 * la disponibilidad, catalog.availability o catalog.manage.
 */
@Controller('orgs/:organizationId/branches/:branchId/catalog')
@UseGuards(OrganizationGuard)
export class BranchCatalogController {
  constructor(private readonly branchCatalog: BranchCatalogService) {}

  /** Productos y opciones con el precio y la disponibilidad en esta sucursal. */
  @Get()
  get(@CurrentTenant() tenant: Tenant, @Param('branchId') branchId: string) {
    return this.branchCatalog.get(tenant, branchId);
  }

  /** `{ price?, isAvailable? }`: precio propio (null = base) y/o agotado. */
  @Patch('products/:productId')
  updateProduct(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Param('productId') productId: string,
    @Body({ schema: updateBranchProductSchema }) body: UpdateBranchProductInput,
    @Ip() ip: string,
  ) {
    return this.branchCatalog.updateProduct(tenant, branchId, productId, body, user.id, ip);
  }

  /** `{ isAvailable }`: marca la opción agotada o disponible en esta sucursal. */
  @Patch('options/:optionId')
  updateOption(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Param('optionId') optionId: string,
    @Body({ schema: updateBranchOptionSchema }) body: UpdateBranchOptionInput,
    @Ip() ip: string,
  ) {
    return this.branchCatalog.updateOption(tenant, branchId, optionId, body, user.id, ip);
  }
}
