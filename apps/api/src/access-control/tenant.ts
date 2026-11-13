import type { OrganizationStatus } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';

/** Local en cuyo contexto se ejecuta la petición, resuelto y verificado por OrganizationGuard. */
export type Tenant = {
  organizationId: string;
  membershipId: string;
  organization: { id: string; name: string; slug: string; status: OrganizationStatus };
  role: { id: string; name: string; isSystem: boolean; permissions: string[] };
};

/** Petición HTTP con el usuario autenticado y, tras el guard, su local. */
export type TenantRequest = {
  user?: AuthUser | null;
  params?: Record<string, string | undefined>;
  tenant?: Tenant;
};
