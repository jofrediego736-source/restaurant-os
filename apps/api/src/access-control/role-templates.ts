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
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.CATALOG_MANAGE,
      PERMISSIONS.CATALOG_AVAILABILITY,
      PERMISSIONS.ORDERS_CREATE,
      PERMISSIONS.ORDERS_VIEW,
      PERMISSIONS.ORDERS_UPDATE_STATUS,
      PERMISSIONS.ORDERS_CANCEL,
      PERMISSIONS.PAYMENTS_CREATE,
      PERMISSIONS.PAYMENTS_VOID,
      PERMISSIONS.PAYMENT_METHODS_MANAGE,
      PERMISSIONS.CASH_OPERATE,
      PERMISSIONS.CASH_VIEW,
      PERMISSIONS.CASH_REGISTERS_MANAGE,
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
      PERMISSIONS.PAYMENTS_CREATE,
      PERMISSIONS.PAYMENTS_VOID,
      PERMISSIONS.CASH_OPERATE,
      PERMISSIONS.CASH_VIEW,
      PERMISSIONS.CASH_REGISTERS_MANAGE,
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
      PERMISSIONS.PAYMENTS_CREATE,
      PERMISSIONS.CASH_OPERATE,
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
  {
    name: 'Contabilidad',
    description: 'Reportes, finanzas y cierres de caja.',
    permissions: [PERMISSIONS.CASH_VIEW, PERMISSIONS.REPORTS_VIEW],
    isSystem: false,
  },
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

/**
 * Medios de pago con los que parte cada local. Son solo ejemplos: el local los renombra,
 * desactiva o agrega los suyos (por ejemplo, el nombre de su POS).
 */
export const DEFAULT_PAYMENT_METHODS = [
  { name: 'Efectivo', kind: 'CASH', requiresReference: false },
  { name: 'Tarjeta de débito', kind: 'CARD', requiresReference: false },
  { name: 'Tarjeta de crédito', kind: 'CARD', requiresReference: false },
  { name: 'Transferencia', kind: 'TRANSFER', requiresReference: false },
] as const;

/** Datos listos para `prisma.paymentMethod.createMany` al crear un local. */
export function buildDefaultPaymentMethods(organizationId: string) {
  return DEFAULT_PAYMENT_METHODS.map((method, sortOrder) => ({ organizationId, ...method, sortOrder }));
}

/** Nombre de la caja con la que parte cada sucursal nueva. El local la renombra o agrega otras. */
export const DEFAULT_CASH_REGISTER_NAME = 'Caja 1';
