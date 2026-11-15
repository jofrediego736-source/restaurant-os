import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Ip, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import { reorderSchema, type ReorderInput } from '../catalog/catalog.schemas.js';
import { PaymentMethodsService } from './payment-methods.service.js';
import {
  createPaymentMethodSchema,
  updatePaymentMethodSchema,
  type CreatePaymentMethodInput,
  type UpdatePaymentMethodInput,
} from './payments.schemas.js';

/** Medios de pago del local. Todo el personal los ve; editarlos exige payment_methods.manage. */
@Controller('orgs/:organizationId/payment-methods')
@UseGuards(OrganizationGuard)
export class PaymentMethodsController {
  constructor(private readonly methods: PaymentMethodsService) {}

  @Get()
  list(@CurrentTenant() tenant: Tenant) {
    return this.methods.list(tenant);
  }

  @Post()
  @RequirePermission(PERMISSIONS.PAYMENT_METHODS_MANAGE)
  create(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Body({ schema: createPaymentMethodSchema }) body: CreatePaymentMethodInput,
    @Ip() ip: string,
  ) {
    return this.methods.create(tenant, body, user.id, ip);
  }

  /** Orden en que se muestran al cobrar: la lista completa de medios, en el orden deseado. */
  @Put('order')
  @RequirePermission(PERMISSIONS.PAYMENT_METHODS_MANAGE)
  reorder(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Body({ schema: reorderSchema }) body: ReorderInput,
    @Ip() ip: string,
  ) {
    return this.methods.reorder(tenant, body, user.id, ip);
  }

  /** Edita el medio de pago o lo archiva (isActive: false). */
  @Patch(':methodId')
  @RequirePermission(PERMISSIONS.PAYMENT_METHODS_MANAGE)
  update(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('methodId') methodId: string,
    @Body({ schema: updatePaymentMethodSchema }) body: UpdatePaymentMethodInput,
    @Ip() ip: string,
  ) {
    return this.methods.update(tenant, methodId, body, user.id, ip);
  }

  /** Borra un medio que nunca se usó (409 PAYMENT_METHOD_IN_USE si ya tiene pagos). */
  @Delete(':methodId')
  @RequirePermission(PERMISSIONS.PAYMENT_METHODS_MANAGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('methodId') methodId: string,
    @Ip() ip: string,
  ): Promise<void> {
    return this.methods.remove(tenant, methodId, user.id, ip);
  }
}
