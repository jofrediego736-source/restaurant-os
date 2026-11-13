import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Ip, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import { createInvitationSchema, type CreateInvitationInput } from './invitations.schemas.js';
import { InvitationsService } from './invitations.service.js';

@Controller('orgs/:organizationId/invitations')
@UseGuards(OrganizationGuard)
@RequirePermission(PERMISSIONS.MEMBERS_MANAGE)
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  /** Crea una invitación. La respuesta trae el enlace una sola vez: compártelo con la persona invitada. */
  @Post()
  create(
    @CurrentTenant() tenant: Tenant,
    @Body({ schema: createInvitationSchema }) body: CreateInvitationInput,
    @Ip() ip: string,
  ) {
    return this.invitations.create(tenant, body, ip);
  }

  /** Invitaciones pendientes. */
  @Get()
  list(@CurrentTenant() tenant: Tenant) {
    return this.invitations.list(tenant);
  }

  @Delete(':invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @CurrentTenant() tenant: Tenant,
    @Param('invitationId') invitationId: string,
    @Ip() ip: string,
  ): Promise<void> {
    await this.invitations.revoke(tenant, invitationId, ip);
  }
}
