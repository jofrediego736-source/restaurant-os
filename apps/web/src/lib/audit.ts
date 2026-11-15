import type { AuditEntry } from "./api/types";
import { formatMoney } from "./format";

/** Acciones del registro de actividad, en palabras. Una acción nueva sin etiqueta se muestra tal cual. */
export const ACTION_LABEL: Record<string, string> = {
  "organization.created": "Creó el local",
  "organization.updated": "Editó los datos del local",
  "branch.created": "Creó una sucursal",
  "branch.updated": "Editó una sucursal",
  "category.created": "Creó una categoría",
  "category.updated": "Editó una categoría",
  "category.deleted": "Eliminó una categoría",
  "categories.reordered": "Reordenó las categorías",
  "product.created": "Creó un producto",
  "product.updated": "Editó un producto",
  "product.deleted": "Eliminó un producto",
  "product.modifier_groups_updated": "Cambió las opciones de un producto",
  "products.reordered": "Reordenó los productos",
  "modifier_group.created": "Creó un grupo de opciones",
  "modifier_group.updated": "Editó un grupo de opciones",
  "modifier_group.deleted": "Eliminó un grupo de opciones",
  "modifier_option.created": "Creó una opción",
  "modifier_option.updated": "Editó una opción",
  "modifier_option.deleted": "Eliminó una opción",
  "modifier_options.reordered": "Reordenó las opciones",
  "branch_product.updated": "Cambió un producto en una sucursal",
  "branch_modifier_option.updated": "Cambió una opción en una sucursal",
  "order.created": "Tomó un pedido",
  "order.status_changed": "Cambió el estado de un pedido",
  "order.cancelled": "Canceló un pedido",
  "payment.recorded": "Registró un pago",
  "payment.voided": "Anuló un pago",
  "payment_method.created": "Creó un medio de pago",
  "payment_method.updated": "Editó un medio de pago",
  "payment_method.deleted": "Eliminó un medio de pago",
  "payment_methods.reordered": "Reordenó los medios de pago",
  "cash_register.created": "Creó una caja",
  "cash_register.updated": "Editó una caja",
  "cash_session.opened": "Abrió un turno de caja",
  "cash_session.closed": "Cerró un turno de caja",
  "cash_movement.recorded": "Registró un movimiento de efectivo",
  "member.invited": "Invitó a una persona",
  "member.updated": "Editó a una persona del equipo",
  "invitation.accepted": "Aceptó una invitación",
  "invitation.revoked": "Revocó una invitación",
  "role.created": "Creó un rol",
  "role.updated": "Editó un rol",
  "role.deleted": "Eliminó un rol",
};

export function actionLabel(action: string): string {
  return ACTION_LABEL[action] ?? action;
}

/** Áreas del filtro (mismas claves que acepta la API en `area`). */
export const AUDIT_AREAS: [string, string][] = [
  ["catalog", "Catálogo"],
  ["orders", "Pedidos"],
  ["payments", "Pagos"],
  ["cash", "Caja"],
  ["team", "Personal y roles"],
  ["branches", "Sucursales"],
  ["organization", "Local"],
];

const FIELD_LABEL: Record<string, string> = {
  name: "Nombre",
  description: "Descripción",
  price: "Precio",
  sku: "SKU",
  isActive: "Activo",
  isAvailable: "Disponible",
  kind: "Tipo",
  requiresReference: "Pide n.º de operación",
  status: "Estado",
  reason: "Motivo",
  notes: "Comentario",
  amount: "Monto",
  tipAmount: "Propina",
  method: "Medio de pago",
  voided: "Anulado",
  type: "Tipo",
  total: "Total",
  number: "Número",
  openingFloat: "Fondo inicial",
  countedCash: "Efectivo contado",
  expectedCash: "Esperado",
  difference: "Diferencia",
  cashLeftInDrawer: "Quedó en el cajón",
  email: "Email",
  roleName: "Rol",
  allBranches: "Todas las sucursales",
  permissions: "Permisos",
  acceptingOrders: "Recibiendo pedidos",
  addressLine: "Dirección",
  commune: "Comuna",
  city: "Ciudad",
  phone: "Teléfono",
  slug: "Dirección web",
  timezone: "Zona horaria",
  currency: "Moneda",
  minSelect: "Mínimo",
  maxSelect: "Máximo",
  priceDelta: "Precio adicional",
};

const MONEY_FIELDS = new Set(["price", "amount", "tipAmount", "total", "openingFloat", "countedCash", "expectedCash", "difference", "cashLeftInDrawer", "priceDelta"]);

/** Ids internos y listas de orden: no le dicen nada a quien revisa la actividad. */
function isInternal(key: string): boolean {
  return key === "order" || key === "newAccount" || /Ids?$/.test(key);
}

export function formatAuditValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  if (typeof value === "boolean") {
    return value ? "Sí" : "No";
  }
  if (typeof value === "number") {
    return MONEY_FIELDS.has(key) ? formatMoney(value) : String(value);
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? "—" : value.map(String).join(", ");
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** Filas "campo: antes → después" de un registro; solo los campos que cambiaron o se informaron. */
export function describeChanges(changes: AuditEntry["changes"]): { label: string; before: string | null; after: string | null }[] {
  const before = changes?.before ?? {};
  const after = changes?.after ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => !isInternal(key));
  return keys
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({
      label: FIELD_LABEL[key] ?? key,
      before: key in before ? formatAuditValue(key, before[key]) : null,
      after: key in after ? formatAuditValue(key, after[key]) : null,
    }));
}
