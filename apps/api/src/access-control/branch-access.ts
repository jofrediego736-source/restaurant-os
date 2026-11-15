import { NotFoundException } from '@nestjs/common';
import { isUuid } from '../common/uuid.js';
import type { Tenant } from './tenant.js';

/**
 * El usuario debe tener acceso a la sucursal (todas, o las asignadas). Si no, 404, sin revelar
 * si la sucursal existe. No consulta la base de datos: la existencia la confirma cada servicio.
 */
export function assertBranchAccess(tenant: Tenant, branchId: string): void {
  if (!isUuid(branchId) || (!tenant.allBranches && !tenant.branchIds.includes(branchId))) {
    throw new NotFoundException('Sucursal no encontrada');
  }
}
