import { PERMISSIONS, type Permission } from './permissions.js';

export type RoleTemplate = {
  name: string;
  description: string;
  permissions: readonly Permission[];
  isSystem: boolean;
};

/**
 * Roles con los que parte cada local al registrarse. Después, el local puede editarlos,
 * eliminarlos o crear otros (excepto el rol de sistema "Dueño").
 * Los roles operativos no tienen permisos todavía: se asignarán a medida que existan
 * las funcionalidades correspondientes (pedidos, caja, cocina, delivery…).
 */
export const DEFAULT_ROLE_TEMPLATES: readonly RoleTemplate[] = [
  {
    name: 'Dueño',
    description: 'Control total del local. Rol de sistema: no se puede editar ni eliminar.',
    permissions: [],
    isSystem: true,
  },
  {
    name: 'Administrador',
    description: 'Administra la configuración del local, su personal y sus roles.',
    permissions: [
      PERMISSIONS.ORGANIZATION_MANAGE,
      PERMISSIONS.ROLES_MANAGE,
      PERMISSIONS.MEMBERS_MANAGE,
      PERMISSIONS.BRANCHES_MANAGE,
      PERMISSIONS.AUDIT_VIEW,
    ],
    isSystem: false,
  },
  { name: 'Encargado', description: 'Encargado de sucursal.', permissions: [], isSystem: false },
  { name: 'Cajero', description: 'Caja y punto de venta.', permissions: [], isSystem: false },
  { name: 'Mesero', description: 'Atención de mesas.', permissions: [], isSystem: false },
  { name: 'Cocina', description: 'Preparación de pedidos.', permissions: [], isSystem: false },
  { name: 'Repartidor', description: 'Entrega de pedidos a domicilio.', permissions: [], isSystem: false },
  { name: 'Contabilidad', description: 'Reportes, finanzas y cierres de caja.', permissions: [], isSystem: false },
];

/** Datos listos para `prisma.role.createMany` al crear un local. */
export function buildDefaultRoles(organizationId: string) {
  return DEFAULT_ROLE_TEMPLATES.map((template) => ({
    organizationId,
    name: template.name,
    description: template.description,
    permissions: [...template.permissions],
    isSystem: template.isSystem,
  }));
}
