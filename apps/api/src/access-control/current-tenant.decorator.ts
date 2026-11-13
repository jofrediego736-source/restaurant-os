import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Tenant, TenantRequest } from './tenant.js';

/** El local de la petición, ya verificado. Solo en rutas protegidas por OrganizationGuard. */
export const CurrentTenant = createParamDecorator((_data: unknown, context: ExecutionContext): Tenant => {
  const tenant = context.switchToHttp().getRequest<TenantRequest>().tenant;
  if (!tenant) {
    throw new Error('@CurrentTenant() requiere @UseGuards(OrganizationGuard) en la ruta');
  }
  return tenant;
});
