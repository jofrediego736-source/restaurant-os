import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Ip, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  advanceOrderSchema,
  cancelOrderSchema,
  createOrderSchema,
  listOrdersQuery,
  quoteOrderSchema,
  type AdvanceOrderInput,
  type CancelOrderInput,
  type CreateOrderInput,
  type ListOrdersQuery,
  type QuoteOrderInput,
} from './orders.schemas.js';
import { OrdersService } from './orders.service.js';

/** Pedidos de una sucursal. Solo para quien tiene acceso a esa sucursal (si no, 404). */
@Controller('orgs/:organizationId/branches/:branchId/orders')
@UseGuards(OrganizationGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** Calcula el total con las reglas del servidor, sin crear el pedido. */
  @Post('quote')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(PERMISSIONS.ORDERS_CREATE)
  quote(
    @CurrentTenant() tenant: Tenant,
    @Param('branchId') branchId: string,
    @Body({ schema: quoteOrderSchema }) body: QuoteOrderInput,
  ) {
    return this.orders.quote(tenant, branchId, body);
  }

  /**
   * Crea el pedido. Exige la cabecera `Idempotency-Key` (un identificador único generado por el
   * cliente para este pedido): reintentar con la misma clave devuelve el mismo pedido.
   */
  @Post()
  @RequirePermission(PERMISSIONS.ORDERS_CREATE)
  create(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body({ schema: createOrderSchema }) body: CreateOrderInput,
    @Ip() ip: string,
  ) {
    return this.orders.create(tenant, branchId, body, idempotencyKey, user.id, ip);
  }

  /** Filtros: `status`, `date` (AAAA-MM-DD), `limit`, `before` (cursor). */
  @Get()
  @RequirePermission(PERMISSIONS.ORDERS_VIEW)
  list(
    @CurrentTenant() tenant: Tenant,
    @Param('branchId') branchId: string,
    @Query({ schema: listOrdersQuery }) query: ListOrdersQuery,
  ) {
    return this.orders.list(tenant, branchId, query);
  }

  @Get(':orderId')
  @RequirePermission(PERMISSIONS.ORDERS_VIEW)
  get(@CurrentTenant() tenant: Tenant, @Param('branchId') branchId: string, @Param('orderId') orderId: string) {
    return this.orders.get(tenant, branchId, orderId);
  }

  /** `{ status }`: avanza al estado siguiente (PREPARING, READY o COMPLETED). */
  @Post(':orderId/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(PERMISSIONS.ORDERS_UPDATE_STATUS)
  advance(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body({ schema: advanceOrderSchema }) body: AdvanceOrderInput,
    @Ip() ip: string,
  ) {
    return this.orders.advance(tenant, branchId, orderId, body, user.id, ip);
  }

  /** `{ reason }`: cancela el pedido si aún no se ha entregado. */
  @Post(':orderId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(PERMISSIONS.ORDERS_CANCEL)
  cancel(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body({ schema: cancelOrderSchema }) body: CancelOrderInput,
    @Ip() ip: string,
  ) {
    return this.orders.cancel(tenant, branchId, orderId, body, user.id, ip);
  }
}
