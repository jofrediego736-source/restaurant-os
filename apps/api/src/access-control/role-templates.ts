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
 * Los permisos de los roles operativos crecen a medida que existen las funcionalidades
 * correspondientes (pedidos, caja, cocina, delivery…). Son solo un punto de partida:
 * cada local los cambia como quiera.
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
      PERMISSIONS.CATALOG_MANAGE,
      PERMISSIONS.CATALOG_AVAILABILITY,
      PERMISSIONS.ORDERS_CREATE,
      PERMISSIONS.ORDERS_VIEW,
      PERMISSIONS.ORDERS_UPDATE_STATUS,
      PERMISSIONS.ORDERS_CANCEL,
    ],
    isSystem: false,
  },
  {
    name: 'Encargado',
    description: 'Encargado de sucursal.',
    permissions: [
      PERMISSIONS.CATALOG_MANAGE,
      PERMISSIONS.CATALOG_AVAILABILITY,
      PERMISSIONS.ORDERS_CREATE,
      PERMISSIONS.ORDERS_VIEW,
      PERMISSIONS.ORDERS_UPDATE_STATUS,
      PERMISSIONS.ORDERS_CANCEL,
    ],
    isSystem: false,
  },
  {
    name: 'Cajero',
    description: 'Caja y punto de venta.',
    permissions: [
      PERMISSIONS.CATALOG_AVAILABILITY,
      PERMISSIONS.ORDERS_CREATE,
      PERMISSIONS.ORDERS_VIEW,
      PERMISSIONS.ORDERS_UPDATE_STATUS,
    ],
    isSystem: false,
  },
  {
    name: 'Mesero',
    description: 'Atención de mesas.',
    permissions: [PERMISSIONS.ORDERS_CREATE, PERMISSIONS.ORDERS_VIEW],
    isSystem: false,
  },
  {
    name: 'Cocina',
    description: 'Preparación de pedidos.',
    permissions: [PERMISSIONS.CATALOG_AVAILABILITY, PERMISSIONS.ORDERS_VIEW, PERMISSIONS.ORDERS_UPDATE_STATUS],
    isSystem: false,
  },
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
