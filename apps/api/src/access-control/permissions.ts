/**
 * Catálogo de permisos del sistema.
 *
 * Cada permiso corresponde a una funcionalidad que la API hace cumplir. Los locales no pueden
 * crear permisos nuevos, pero sí deciden qué roles tienen cada uno. El catálogo crece a medida
 * que se implementan funcionalidades: no se agregan permisos de funcionalidades inexistentes.
 */
export const PERMISSIONS = {
  /** Editar la configuración del local (datos del negocio, apariencia, horarios…). */
  ORGANIZATION_MANAGE: 'organization.manage',
  /** Crear, editar y eliminar roles del local. */
  ROLES_MANAGE: 'roles.manage',
  /** Invitar, editar y dar de baja al personal del local. */
  MEMBERS_MANAGE: 'members.manage',
  /** Crear y editar sucursales, pausar o reanudar sus pedidos y archivarlas. */
  BRANCHES_MANAGE: 'branches.manage',
  /** Consultar el registro de actividad del local. */
  AUDIT_VIEW: 'audit.view',
  /** Ver los reportes de ventas, cobros, productos y caja de las sucursales asignadas. */
  REPORTS_VIEW: 'reports.view',
  /** Crear y editar categorías, productos, grupos de opciones y precios. */
  CATALOG_MANAGE: 'catalog.manage',
  /** Marcar productos y opciones como agotados o disponibles en las sucursales asignadas. */
  CATALOG_AVAILABILITY: 'catalog.availability',
  /** Tomar pedidos en las sucursales asignadas. */
  ORDERS_CREATE: 'orders.create',
  /** Ver los pedidos de las sucursales asignadas. */
  ORDERS_VIEW: 'orders.view',
  /** Avanzar el estado de los pedidos (en preparación, listo, entregado). */
  ORDERS_UPDATE_STATUS: 'orders.update_status',
  /** Cancelar pedidos, con motivo. */
  ORDERS_CANCEL: 'orders.cancel',
  /** Registrar pagos de pedidos (efectivo, POS, transferencia…). */
  PAYMENTS_CREATE: 'payments.create',
  /** Anular pagos mal registrados, con motivo. */
  PAYMENTS_VOID: 'payments.void',
  /** Crear y editar los medios de pago del local. */
  PAYMENT_METHODS_MANAGE: 'payment_methods.manage',
  /** Abrir y cerrar turnos de caja y registrar movimientos de efectivo. */
  CASH_OPERATE: 'cash.operate',
  /** Ver los turnos de caja con lo esperado y sus totales (supervisión). */
  CASH_VIEW: 'cash.view',
  /** Crear, editar y archivar las cajas de las sucursales. */
  CASH_REGISTERS_MANAGE: 'cash_registers.manage',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

/** Descripción de cada permiso, para la pantalla de edición de roles. */
export const PERMISSION_DESCRIPTIONS: Record<Permission, string> = {
  'organization.manage': 'Editar la configuración del local',
  'roles.manage': 'Crear, editar y eliminar roles',
  'members.manage': 'Gestionar el personal: roles, sucursales y suspensiones',
  'branches.manage': 'Crear y editar sucursales, y pausar sus pedidos',
  'audit.view': 'Consultar el registro de actividad',
  'reports.view': 'Ver los reportes de ventas, cobros, productos y caja',
  'catalog.manage': 'Editar el catálogo: categorías, productos, opciones y precios',
  'catalog.availability': 'Marcar productos y opciones como agotados en sus sucursales',
  'orders.create': 'Tomar pedidos en sus sucursales',
  'orders.view': 'Ver los pedidos de sus sucursales',
  'orders.update_status': 'Avanzar el estado de los pedidos (en preparación, listo, entregado)',
  'orders.cancel': 'Cancelar pedidos, indicando el motivo',
  'payments.create': 'Registrar pagos de pedidos',
  'payments.void': 'Anular pagos mal registrados, indicando el motivo',
  'payment_methods.manage': 'Crear y editar los medios de pago del local',
  'cash.operate': 'Abrir y cerrar turnos de caja y registrar movimientos de efectivo',
  'cash.view': 'Ver los turnos de caja, lo esperado y sus totales',
  'cash_registers.manage': 'Crear, editar y archivar las cajas',
};

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(PERMISSIONS);

export function isPermission(value: string): value is Permission {
  return (ALL_PERMISSIONS as readonly string[]).includes(value);
}

/** Datos mínimos de un rol necesarios para evaluar permisos. */
export type RolePermissions = {
  isSystem: boolean;
  permissions: readonly string[];
};

/** Un rol de sistema (Dueño) tiene siempre todos los permisos, incluidos los que se agreguen después. */
export function hasPermission(role: RolePermissions, permission: Permission): boolean {
  return role.isSystem || role.permissions.includes(permission);
}

/** Permisos que un rol tiene realmente: todos para el rol de sistema; para el resto, solo los del catálogo. */
export function effectivePermissions(role: RolePermissions): Permission[] {
  return role.isSystem ? [...ALL_PERMISSIONS] : role.permissions.filter(isPermission);
}
