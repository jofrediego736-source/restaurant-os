import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Ip, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import { OrderPaymentsService } from './order-payments.service.js';
import { recordPaymentSchema, voidPaymentSchema, type RecordPaymentInput, type VoidPaymentInput } from './payments.schemas.js';

/** Pagos de un pedido. Registrar y anular responden con el pedido actualizado. */
@Controller('orgs/:organizationId/branches/:branchId/orders/:orderId/payments')
@UseGuards(OrganizationGuard)
export class OrderPaymentsController {
  constructor(private readonly payments: OrderPaymentsService) {}

  @Get()
  @RequirePermission(PERMISSIONS.ORDERS_VIEW)
  list(@CurrentTenant() tenant: Tenant, @Param('branchId') branchId: string, @Param('orderId') orderId: string) {
    return this.payments.list(tenant, branchId, orderId);
  }

  /** Registra un pago. Exige la cabecera Idempotency-Key, como al crear un pedido. */
  @Post()
  @RequirePermission(PERMISSIONS.PAYMENTS_CREATE)
  record(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body({ schema: recordPaymentSchema }) body: RecordPaymentInput,
    @Ip() ip: string,
  ) {
    return this.payments.record(tenant, branchId, orderId, body, idempotencyKey, user.id, ip);
  }

  /** `{ reason }`: anula el pago. La devolución del dinero, si corresponde, se hace en el POS. */
  @Post(':paymentId/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(PERMISSIONS.PAYMENTS_VOID)
  void(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Param('paymentId') paymentId: string,
    @Body({ schema: voidPaymentSchema }) body: VoidPaymentInput,
    @Ip() ip: string,
  ) {
    return this.payments.void(tenant, branchId, orderId, paymentId, body, user.id, ip);
  }
}
