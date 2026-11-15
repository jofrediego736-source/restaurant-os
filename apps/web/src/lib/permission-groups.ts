import type { PermissionInfo } from "./api/types";

/** Grupos de la pantalla de roles, por el prefijo del permiso ("cash.view" → Caja). */
const GROUPS: { label: string; prefixes: string[] }[] = [
  { label: "Catálogo", prefixes: ["catalog"] },
  { label: "Pedidos", prefixes: ["orders"] },
  { label: "Pagos", prefixes: ["payments", "payment_methods"] },
  { label: "Caja", prefixes: ["cash", "cash_registers"] },
  { label: "Reportes", prefixes: ["reports"] },
  { label: "Administración", prefixes: ["organization", "roles", "members", "branches", "audit"] },
];

/** Agrupa el catálogo de permisos; uno con prefijo desconocido (permiso nuevo) va a "Otros". */
export function groupPermissions(permissions: readonly PermissionInfo[]): { label: string; permissions: PermissionInfo[] }[] {
  const groups = GROUPS.map((group) => ({ label: group.label, permissions: [] as PermissionInfo[] }));
  const others: PermissionInfo[] = [];
  for (const permission of permissions) {
    const prefix = permission.key.split(".")[0];
    const index = GROUPS.findIndex((group) => group.prefixes.includes(prefix));
    (index === -1 ? others : groups[index].permissions).push(permission);
  }
  return [...groups, { label: "Otros", permissions: others }].filter((group) => group.permissions.length > 0);
}
