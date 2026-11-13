import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Ip, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  createModifierGroupSchema,
  createModifierOptionSchema,
  reorderSchema,
  updateModifierGroupSchema,
  updateModifierOptionSchema,
  type CreateModifierGroupInput,
  type CreateModifierOptionInput,
  type ReorderInput,
  type UpdateModifierGroupInput,
  type UpdateModifierOptionInput,
} from './catalog.schemas.js';
import { ModifierGroupsService } from './modifier-groups.service.js';

/**
 * Grupos de opciones ("Tamaño", "Agregados") y sus opciones. Todo el personal del local los ve;
 * editarlos exige catalog.manage. Las respuestas de las opciones devuelven el grupo completo.
 */
@Controller('orgs/:organizationId/catalog/modifier-groups')
@UseGuards(OrganizationGuard)
export class ModifierGroupsController {
  constructor(private readonly groups: ModifierGroupsService) {}

  @Get()
  list(@CurrentTenant() tenant: Tenant) {
    return this.groups.list(tenant);
  }

  @Post()
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  create(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Body({ schema: createModifierGroupSchema }) body: CreateModifierGroupInput,
    @Ip() ip: string,
  ) {
    return this.groups.create(tenant, body, user.id, ip);
  }

  @Get(':groupId')
  get(@CurrentTenant() tenant: Tenant, @Param('groupId') groupId: string) {
    return this.groups.get(tenant, groupId);
  }

  @Patch(':groupId')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  update(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Body({ schema: updateModifierGroupSchema }) body: UpdateModifierGroupInput,
    @Ip() ip: string,
  ) {
    return this.groups.update(tenant, groupId, body, user.id, ip);
  }

  /** Borra el grupo y sus opciones (409 MODIFIER_GROUP_IN_USE si algún producto lo usa). */
  @Delete(':groupId')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Ip() ip: string,
  ): Promise<void> {
    return this.groups.remove(tenant, groupId, user.id, ip);
  }

  @Post(':groupId/options')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  createOption(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Body({ schema: createModifierOptionSchema }) body: CreateModifierOptionInput,
    @Ip() ip: string,
  ) {
    return this.groups.createOption(tenant, groupId, body, user.id, ip);
  }

  /** Orden de las opciones: la lista completa, en el orden deseado. */
  @Put(':groupId/options/order')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  reorderOptions(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Body({ schema: reorderSchema }) body: ReorderInput,
    @Ip() ip: string,
  ) {
    return this.groups.reorderOptions(tenant, groupId, body, user.id, ip);
  }

  /** Edita la opción o la archiva (isActive: false). */
  @Patch(':groupId/options/:optionId')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  updateOption(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('optionId') optionId: string,
    @Body({ schema: updateModifierOptionSchema }) body: UpdateModifierOptionInput,
    @Ip() ip: string,
  ) {
    return this.groups.updateOption(tenant, groupId, optionId, body, user.id, ip);
  }

  @Delete(':groupId/options/:optionId')
  @RequirePermission(PERMISSIONS.CATALOG_MANAGE)
  removeOption(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('optionId') optionId: string,
    @Ip() ip: string,
  ) {
    return this.groups.removeOption(tenant, groupId, optionId, user.id, ip);
  }
}
