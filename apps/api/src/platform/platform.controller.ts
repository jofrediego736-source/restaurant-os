import { Body, Controller, Get, Ip, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/auth.types.js';
import { PlatformGuard } from './platform.guard.js';
import {
  listOrganizationsQuery,
  updateOrganizationStatusSchema,
  type ListOrganizationsQuery,
  type UpdateOrganizationStatusInput,
} from './platform.schemas.js';
import { PlatformService } from './platform.service.js';

/**
 * Administración de Restaurant OS sobre sus clientes. Exige sesión con segundo factor
 * verificado y estar registrado en platform_admins.
 */
@Controller('platform')
@Authenticate({ mfa: true })
@UseGuards(PlatformGuard)
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  /** Locales del SaaS, con búsqueda por nombre o identificador y filtro por estado. */
  @Get('organizations')
  list(@Query({ schema: listOrganizationsQuery }) query: ListOrganizationsQuery) {
    return this.platform.listOrganizations(query);
  }

  @Get('organizations/:organizationId')
  get(@Param('organizationId') organizationId: string) {
    return this.platform.getOrganization(organizationId);
  }

  /** Suspende (el personal del local deja de poder entrar) o reactiva un local, con motivo. */
  @Patch('organizations/:organizationId/status')
  updateStatus(
    @Param('organizationId') organizationId: string,
    @Body({ schema: updateOrganizationStatusSchema }) body: UpdateOrganizationStatusInput,
    @CurrentUser() user: AuthUser,
    @Ip() ip: string,
  ) {
    return this.platform.updateStatus(organizationId, body, user.id, ip);
  }
}
