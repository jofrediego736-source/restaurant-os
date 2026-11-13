import { SetMetadata } from '@nestjs/common';
import type { Permission } from './permissions.js';

export const REQUIRED_PERMISSIONS = 'restaurant-os:required-permissions';

/**
 * Permisos que exige una ruta (o todas las de un controlador), evaluados por OrganizationGuard
 * contra el rol del usuario en el local de la URL. Se exigen todos los indicados.
 */
export const RequirePermission = (...permissions: Permission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);
