import { Body, Controller, Get, Ip, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import type { AuthUser } from '../auth/auth.types.js';
import { CashRegistersService } from './cash-registers.service.js';
import {
  createCashRegisterSchema,
  updateCashRegisterSchema,
  type CreateCashRegisterInput,
  type UpdateCashRegisterInput,
} from './cash.schemas.js';

/** Cajas de una sucursal. El personal con acceso a la sucursal las ve; editarlas exige cash_registers.manage. */
@Controller('orgs/:organizationId/branches/:branchId/cash-registers')
@UseGuards(OrganizationGuard)
export class CashRegistersController {
  constructor(private readonly registers: CashRegistersService) {}

  /** Cajas con su turno abierto, si lo tienen. */
  @Get()
  list(@CurrentTenant() tenant: Tenant, @Param('branchId') branchId: string) {
    return this.registers.list(tenant, branchId);
  }

  @Post()
  @RequirePermission(PERMISSIONS.CASH_REGISTERS_MANAGE)
  create(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Body({ schema: createCashRegisterSchema }) body: CreateCashRegisterInput,
    @Ip() ip: string,
  ) {
    return this.registers.create(tenant, branchId, body, user.id, ip);
  }

  /** Renombra o archiva (isActive: false) la caja. */
  @Patch(':registerId')
  @RequirePermission(PERMISSIONS.CASH_REGISTERS_MANAGE)
  update(
    @CurrentTenant() tenant: Tenant,
    @CurrentUser() user: AuthUser,
    @Param('branchId') branchId: string,
    @Param('registerId') registerId: string,
    @Body({ schema: updateCashRegisterSchema }) body: UpdateCashRegisterInput,
    @Ip() ip: string,
  ) {
    return this.registers.update(tenant, branchId, registerId, body, user.id, ip);
  }
}
