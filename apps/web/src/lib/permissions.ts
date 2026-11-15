import type { MyOrganization } from "./api/types";

/** Si el rol tiene el permiso. El rol de sistema (Dueño) los tiene todos. */
export function can(organization: Pick<MyOrganization, "role" | "permissions">, permission: string): boolean {
  return organization.role.isSystem || organization.permissions.includes(permission);
}

/** Si tiene al menos uno de los permisos. */
export function canAny(organization: Pick<MyOrganization, "role" | "permissions">, permissions: readonly string[]): boolean {
  return permissions.some((permission) => can(organization, permission));
}
