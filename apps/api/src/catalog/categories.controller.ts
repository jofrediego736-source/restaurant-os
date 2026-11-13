import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Ip, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  createCategorySchema,
  reorderSchema,
  updateCategorySchema,
  type CreateCategoryInput,
  type ReorderInput,
  type UpdateCategoryInput,
} from './catalog.schemas.js';
import { CategoriesService } from './categories.service.js';
import { ProductsService } from './products.service.js';

/** Categorías del catálogo. Todo el personal del local las ve; editarlas exige catalog.manage. */
@Controller('orgs/:organizationId/catalog/categories')
@UseGuards(OrganizationGuard)
export class CategoriesController {
  constructor(
    private readonly categories: CategoriesService,
    private readonly products: ProductsService,
  ) {}

  @Get()
  list(@CurrentTenant() tenant: Tenant) {
    return this.categories.list(tenant);
  }

  @Post()
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  create(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Body({ schema: createCategorySchema }) body: CreateCategoryInput,
    @Ip() ip: string,
  ) {
    return this.categories.create(tenant, body, user.id, ip);
  }

  /** Orden del menú: la lista completa de categorías, en el orden deseado. */
  @Put('order')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  reorder(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Body({ schema: reorderSchema }) body: ReorderInput,
    @Ip() ip: string,
  ) {
    return this.categories.reorder(tenant, body, user.id, ip);
  }

  @Get(':categoryId')
  get(@CurrentTenant() tenant: Tenant, @Param('categoryId') categoryId: string) {
    return this.categories.get(tenant, categoryId);
  }

  /** Edita la categoría o la archiva (isActive: false). */
  @Patch(':categoryId')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  update(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('categoryId') categoryId: string,
    @Body({ schema: updateCategorySchema }) body: UpdateCategoryInput,
    @Ip() ip: string,
  ) {
    return this.categories.update(tenant, categoryId, body, user.id, ip);
  }

  /** Borra una categoría vacía (409 CATEGORY_NOT_EMPTY si tiene productos). */
  @Delete(':categoryId')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('categoryId') categoryId: string,
    @Ip() ip: string,
  ): Promise<void> {
    return this.categories.remove(tenant, categoryId, user.id, ip);
  }

  /** Orden de los productos dentro de la categoría: la lista completa, en el orden deseado. */
  @Put(':categoryId/products/order')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  reorderProducts(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('categoryId') categoryId: string,
    @Body({ schema: reorderSchema }) body: ReorderInput,
    @Ip() ip: string,
  ) {
    return this.products.reorder(tenant, categoryId, body, user.id, ip);
  }
}
