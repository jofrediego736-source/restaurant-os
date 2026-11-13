import { Body, Controller, Get, Ip, Param, Patch, UseGuards } from '@nestjs/common';
import { CurrentTenant } from '../access-control/current-tenant.decorator.js';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { Tenant } from '../access-control/tenant.js';
import { updateMemberSchema, type UpdateMemberInput } from './members.schemas.js';
import { MembersService } from './members.service.js';

@Controller('orgs/:organizationId/members')
@UseGuards(OrganizationGuard)
@RequirePermission(PERMISSIONS.MEMBERS_MANAGE)
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  list(@CurrentTenant() tenant: Tenant) {
    return this.members.list(tenant);
  }

  @Get(':membershipId')
  get(@CurrentTenant() tenant: Tenant, @Param('membershipId') membershipId: string) {
    return this.members.get(tenant, membershipId);
  }

  /** Cambia el rol, asigna sucursales, o suspende y reactiva el acceso de un miembro. */
  @Patch(':membershipId')
  update(
    @CurrentTenant() tenant: Tenant,
    @Param('membershipId') membershipId: string,
    @Body({ schema: updateMemberSchema }) body: UpdateMemberInput,
    @Ip() ip: string,
  ) {
    return this.members.update(tenant, membershipId, body, ip);
  }
}
