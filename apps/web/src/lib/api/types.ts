/**
 * Respuestas de la API que usa el panel. Escritas a mano: la documentación Swagger de la API
 * describe los cuerpos que se envían, pero no las respuestas.
 */

export type OrganizationStatus = "ACTIVE" | "SUSPENDED";

/** Un local del usuario, con su rol y sus permisos efectivos en él (GET /auth/me). */
export type MyOrganization = {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  membershipStatus: "ACTIVE" | "SUSPENDED";
  role: { id: string; name: string; isSystem: boolean };
  permissions: string[];
};

export type Me = {
  id: string;
  email: string;
  name: string;
  organizations: MyOrganization[];
};

/** POST /auth/sign-in: con segundo factor activo, solo { mfaRequired: true }. */
export type SignInResponse = Me | { mfaRequired: true };

export type Branch = {
  id: string;
  name: string;
  addressLine: string | null;
  commune: string | null;
  city: string | null;
  phone: string | null;
  isActive: boolean;
  acceptingOrders: boolean;
};

// ─── Catálogo ───────────────────────────────────────────────────────────────

export type Category = {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
};

/** Producto en la lista (GET /catalog/products). */
export type ProductSummary = {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: number;
  sku: string | null;
  isActive: boolean;
  sortOrder: number;
  modifierGroupIds: string[];
};

export type ModifierOption = {
  id: string;
  name: string;
  priceDelta: number;
  isActive: boolean;
  sortOrder: number;
};

export type ModifierGroup = {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  productCount: number;
  options: ModifierOption[];
};

/** Catálogo visto desde una sucursal (GET /branches/:branchId/catalog). */
export type BranchCatalog = {
  branchId: string;
  products: {
    productId: string;
    categoryId: string;
    name: string;
    isActive: boolean;
    basePrice: number;
    /** Precio propio de la sucursal; null = usa el precio base. */
    branchPrice: number | null;
    /** Precio que se cobra en la sucursal. */
    price: number;
    isAvailable: boolean;
  }[];
  options: { optionId: string; groupId: string; name: string; isActive: boolean; isAvailable: boolean }[];
};

// ─── Pedidos ────────────────────────────────────────────────────────────────

/** Cotización del servidor (POST /orders/quote): los precios los calcula siempre la API. */
export type OrderQuote = {
  items: { productId: string; productName: string; unitPrice: number; optionsPrice: number; quantity: number; lineTotal: number }[];
  subtotal: number;
  total: number;
};

/** Lo que el punto de venta usa de un pedido recién creado. */
export type CreatedOrder = { id: string; number: number; total: number };
