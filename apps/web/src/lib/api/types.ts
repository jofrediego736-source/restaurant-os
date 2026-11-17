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

// ─── Pagos y caja ───────────────────────────────────────────────────────────

export type PaymentMethodKind = "CASH" | "CARD" | "TRANSFER" | "OTHER";

export type PaymentMethod = {
  id: string;
  name: string;
  kind: PaymentMethodKind;
  requiresReference: boolean;
  isActive: boolean;
  sortOrder: number;
};

/** Lo mínimo de un pedido para cobrarlo. */
export type PayableOrder = { id: string; number: number; total: number; paidAmount: number };

/** Turno de caja en la lista (GET /cash-sessions). */
export type CashSessionSummary = {
  id: string;
  register: { id: string; name: string };
  status: "OPEN" | "CLOSED";
  openedBy: { id: string; name: string } | null;
  openedAt: string;
};

export type CashRegister = {
  id: string;
  name: string;
  isActive: boolean;
  openSession: { id: string; openedAt: string; openedBy: { id: string; name: string } | null } | null;
  /** Efectivo que quedó en el cajón al cerrar el turno anterior (fondo sugerido). */
  suggestedOpeningFloat: number | null;
};

export type SessionTotals = {
  byMethod: { methodId: string; name: string; kind: PaymentMethodKind; count: number; amount: number; tips: number }[];
  salesTotal: number;
  tipsTotal: number;
  paymentsCount: number;
  voidedCount: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
};

/** Detalle de un turno (GET /cash-sessions/:id). `totals` es null mientras está abierto y no se tiene cash.view. */
export type CashSessionDetail = {
  id: string;
  register: { id: string; name: string };
  status: "OPEN" | "CLOSED";
  openingFloat: number;
  openingNotes: string | null;
  openedBy: { id: string; name: string } | null;
  openedAt: string;
  movements: { id: string; type: "IN" | "OUT"; amount: number; reason: string; createdBy: { id: string; name: string } | null; createdAt: string }[];
  closing: {
    closedBy: { id: string; name: string } | null;
    closedAt: string;
    countedCash: number;
    expectedCash: number;
    difference: number;
    notes: string | null;
    cashLeftInDrawer: number | null;
  } | null;
  totals: SessionTotals | null;
};

/** Turno en el historial: los montos solo vienen con cash.view. */
export type ClosedSessionSummary = CashSessionSummary & {
  closedBy: { id: string; name: string } | null;
  closedAt: string | null;
  countedCash?: number;
  expectedCash?: number;
  difference?: number;
};

// ─── Pedidos ────────────────────────────────────────────────────────────────

export type OrderStatus = "RECEIVED" | "PREPARING" | "READY" | "COMPLETED" | "CANCELLED";
export type OrderPaymentStatus = "UNPAID" | "PARTIAL" | "PAID";
export type OrderType = "DINE_IN" | "TAKEAWAY";

/** Pedido en la lista (GET /orders). */
export type OrderSummary = {
  id: string;
  number: number;
  businessDate: string;
  type: OrderType;
  status: OrderStatus;
  tableLabel: string | null;
  contactName: string | null;
  total: number;
  paidAmount: number;
  paymentStatus: OrderPaymentStatus;
  itemCount: number;
  createdAt: string;
};

type Person = { id: string; name: string } | null;

/** Detalle de un pedido (GET /orders/:id y respuesta de avanzar, cancelar, cobrar o anular). */
export type OrderDetail = Omit<OrderSummary, "itemCount"> & {
  contactPhone: string | null;
  notes: string | null;
  subtotal: number;
  balance: number;
  createdBy: Person;
  items: {
    id: string;
    productName: string;
    quantity: number;
    lineTotal: number;
    notes: string | null;
    modifiers: { optionId: string; groupName: string; optionName: string; priceDelta: number }[];
  }[];
  payments: {
    id: string;
    method: { id: string; name: string; kind: PaymentMethodKind };
    amount: number;
    tipAmount: number;
    change: number | null;
    reference: string | null;
    cashSessionId: string | null;
    receivedBy: Person;
    createdAt: string;
    voidedAt: string | null;
    voidReason: string | null;
    voidedBy: Person;
  }[];
  history: { fromStatus: OrderStatus | null; toStatus: OrderStatus; reason: string | null; changedBy: Person; createdAt: string }[];
};

// ─── Personal y roles ───────────────────────────────────────────────────────

export type Member = {
  id: string;
  user: { id: string; name: string; email: string; isActive: boolean };
  role: { id: string; name: string; isSystem: boolean };
  status: "ACTIVE" | "SUSPENDED";
  allBranches: boolean;
  branches: { id: string; name: string }[];
  createdAt: string;
};

export type Invitation = {
  id: string;
  email: string;
  role: { id: string; name: string };
  allBranches: boolean;
  branchIds: string[];
  expiresAt: string;
  createdAt: string;
};

/** POST /invitations: el token viene una sola vez. */
export type CreatedInvitation = { invitation: Invitation; token: string; acceptPath: string };

/** GET /invitations/:token (pública). */
export type InvitationPreview = {
  organization: { name: string };
  role: { name: string };
  email: string;
  expiresAt: string;
  accountExists: boolean;
};

export type Role = {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  createdAt: string;
  updatedAt: string;
};

export type PermissionInfo = { key: string; description: string };

// ─── Seguridad y actividad ──────────────────────────────────────────────────

export type MfaStatus = { enabled: boolean; remainingRecoveryCodes: number };
/** POST /auth/mfa/enroll: clave (base32) y enlace otpauth:// para la app autenticadora. */
export type MfaEnrollment = { secret: string; uri: string };
export type RecoveryCodes = { recoveryCodes: string[] };

export type AuditEntry = {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  changes: { before?: Record<string, unknown>; after?: Record<string, unknown> } | null;
  ipAddress: string | null;
  createdAt: string;
  actor: { id: string; name: string } | null;
};

/** Pedido para la pantalla de cocina (GET /orders?include=items): qué preparar, sin precios. */
export type KitchenOrder = OrderSummary & {
  notes: string | null;
  items: { id: string; productName: string; quantity: number; notes: string | null; modifiers: { groupName: string; optionName: string }[] }[];
};

// ─── Reportes ───────────────────────────────────────────────────────────────

/** GET /reports/sales: ventas por día del negocio; cobrado y propinas por fecha de pago. */
export type SalesReport = {
  from: string;
  to: string;
  branchId: string | null;
  timeZone: string;
  summary: {
    orders: number;
    sales: number;
    averageTicket: number;
    collected: number;
    tips: number;
    outstanding: number;
    cancelledCount: number;
    cancelledAmount: number;
    voidedPayments: number;
  };
  byDay: { date: string; orders: number; sales: number }[];
  byHour: { hour: number; orders: number; sales: number }[];
  byMethod: { methodId: string; name: string; kind: PaymentMethodKind; count: number; amount: number; tips: number }[];
  products: { productId: string; name: string; quantity: number; amount: number }[];
  byBranch: { branchId: string; name: string; orders: number; sales: number }[];
  cash: { closedSessions: number; sessionsWithDifference: number; shortage: number; surplus: number; net: number };
};

/** GET /orgs/:id: datos del local (más el rol y los permisos de quien consulta). */
export type OrganizationSettings = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
};

/** GET /orgs/:id/backup-status: respaldos del PC del local (deshabilitado en desarrollo). */
export type BackupStatus =
  | { enabled: false }
  | {
      enabled: true;
      lastBackupAt: string | null;
      driveEnabled: boolean;
      lastDriveCopyAt: string | null;
      lastError: string | null;
      lastErrorAt: string | null;
      stale: boolean;
    };
