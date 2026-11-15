import { Body, Controller, Get, HttpCode, HttpStatus, Ip, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import { CashSessionsService } from './cash-sessions.service.js';
import {
  cashMovementSchema,
  closeCashSessionSchema,
  listCashSessionsQuery,
  openCashSessionSchema,
  type CashMovementInput,
  type CloseCashSessionInput,
  type ListCashSessionsQuery,
  type OpenCashSessionInput,
} from './cash.schemas.js';

/**
 * Turnos de caja de una sucursal. Verlos exige cash.operate o cash.view (lo comprueba el
 * servicio); lo esperado y los totales solo los ve quien tiene cash.view (cierre ciego).
 */
@Controller('orgs/:organizationId/branches/:branchId/cash-sessions')
@UseGuards(OrganizationGuard)
export class CashSessionsController {
  constructor(private readonly sessions: CashSessionsService) {}

  /** `{ registerId, openingFloat, notes? }`: abre un turno en la caja. */
  @Post()
  @RequirePermission(PERMISSIONS.CASH_OPERATE)
  open(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Body({ schema: openCashSessionSchema }) body: OpenCashSessionInput,
    @Ip() ip: string,
  ) {
    return this.sessions.open(tenant, branchId, body, user.id, ip);
  }

  /** Filtros: `status`, `registerId`, `limit`, `before` (cursor). */
  @Get()
  list(
    @CurrentTenant() tenant: Tenant,
    @Param('branchId') branchId: string,
    @Query({ schema: listCashSessionsQuery }) query: ListCashSessionsQuery,
  ) {
    return this.sessions.list(tenant, branchId, query);
  }

  @Get(':sessionId')
  get(@CurrentTenant() tenant: Tenant, @Param('branchId') branchId: string, @Param('sessionId') sessionId: string) {
    return this.sessions.get(tenant, branchId, sessionId);
  }

  /** `{ type: 'IN' | 'OUT', amount, reason }`: efectivo que entra o sale sin ser una venta. */
  @Post(':sessionId/movements')
  @RequirePermission(PERMISSIONS.CASH_OPERATE)
  addMovement(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Param('sessionId') sessionId: string,
    @Body({ schema: cashMovementSchema }) body: CashMovementInput,
    @Ip() ip: string,
  ) {
    return this.sessions.addMovement(tenant, branchId, sessionId, body, user.id, ip);
  }

  /**
   * `{ countedCash, notes?, cashLeftInDrawer? }`: cierra el turno. Si el contado no coincide con
   * lo esperado, el comentario es obligatorio. Responde con la diferencia y el resumen.
   */
  @Post(':sessionId/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(PERMISSIONS.CASH_OPERATE)
  close(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Param('sessionId') sessionId: string,
    @Body({ schema: closeCashSessionSchema }) body: CloseCashSessionInput,
    @Ip() ip: string,
  ) {
    return this.sessions.close(tenant, branchId, sessionId, body, user.id, ip);
  }
}
