import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Ip, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  createProductSchema,
  listProductsQuery,
  setProductModifierGroupsSchema,
  updateProductSchema,
  type CreateProductInput,
  type ListProductsQuery,
  type SetProductModifierGroupsInput,
  type UpdateProductInput,
} from './catalog.schemas.js';
import { ProductsService } from './products.service.js';

/** Productos del catálogo. Todo el personal del local los ve; editarlos exige catalog.manage. */
@Controller('orgs/:organizationId/catalog/products')
@UseGuards(OrganizationGuard)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  /** Todos los productos, o los de una categoría (?categoryId=). */
  @Get()
  list(@CurrentTenant() tenant: Tenant, @Query({ schema: listProductsQuery }) query: ListProductsQuery) {
    return this.products.list(tenant, query);
  }

  @Post()
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  create(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Body({ schema: createProductSchema }) body: CreateProductInput,
    @Ip() ip: string,
  ) {
    return this.products.create(tenant, body, user.id, ip);
  }

  /** Detalle con sus grupos de opciones y las opciones de cada uno. */
  @Get(':productId')
  get(@CurrentTenant() tenant: Tenant, @Param('productId') productId: string) {
    return this.products.get(tenant, productId);
  }

  /** Edita el producto, lo cambia de categoría o lo archiva (isActive: false). */
  @Patch(':productId')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  update(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('productId') productId: string,
    @Body({ schema: updateProductSchema }) body: UpdateProductInput,
    @Ip() ip: string,
  ) {
    return this.products.update(tenant, productId, body, user.id, ip);
  }

  @Delete(':productId')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('productId') productId: string,
    @Ip() ip: string,
  ): Promise<void> {
    return this.products.remove(tenant, productId, user.id, ip);
  }

  /** Grupos de opciones que ofrece el producto, en orden. Reemplaza la lista anterior. */
  @Put(':productId/modifier-groups')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  setModifierGroups(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('productId') productId: string,
    @Body({ schema: setProductModifierGroupsSchema }) body: SetProductModifierGroupsInput,
    @Ip() ip: string,
  ) {
    return this.products.setModifierGroups(tenant, productId, body, user.id, ip);
  }
}
