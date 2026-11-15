"use client";

import { useEffect, useMemo, useState } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiError } from "@/lib/api/client";
import { PaymentDialog } from "@/components/payments/payment-dialog";
import type { Branch, BranchCatalog, Category, CreatedOrder, ModifierGroup, OrderQuote, PayableOrder, ProductSummary } from "@/lib/api/types";
import { readPreference, writePreference } from "@/lib/browser-storage";
import { addLine, itemCount, removeLine, setNotes, setQuantity, toOrderItems, type CartLine } from "@/lib/cart";
import { formatMoney } from "@/lib/format";
import { can } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";
import { CartPanel, type OrderDetails } from "./cart-panel";
import { OptionsDialog } from "./options-dialog";
import { ProductGrid } from "./product-grid";
import type { SellableProduct } from "./types";

const EMPTY_DETAILS: OrderDetails = { type: "DINE_IN", tableLabel: "", contactName: "", contactPhone: "", notes: "" };
const QUOTE_DELAY_MS = 350;

/**
 * Punto de venta. En pantallas anchas, productos y pedido van lado a lado; en las angostas, el
 * pedido se abre desde una barra fija abajo. Los montos los calcula siempre la API.
 */
export function PointOfSale() {
  const organization = useCurrentOrganization();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const branches = useApiData<Branch[]>(orgPath && `${orgPath}/branches`);
  const categories = useApiData<Category[]>(orgPath && `${orgPath}/catalog/categories`);
  const products = useApiData<ProductSummary[]>(orgPath && `${orgPath}/catalog/products`);
  const groups = useApiData<ModifierGroup[]>(orgPath && `${orgPath}/catalog/modifier-groups`);

  // La sucursal se recuerda en este navegador (la tablet de la caja casi siempre usa la misma).
  const [chosenBranchId, setChosenBranchId] = useState<string | null>(() => readPreference("pos-branch"));
  const sellingBranches = branches.data?.filter((branch) => branch.isActive && branch.acceptingOrders) ?? [];
  const branch = sellingBranches.find((item) => item.id === chosenBranchId) ?? sellingBranches[0] ?? null;
  const branchCatalog = useApiData<BranchCatalog>(orgPath && branch ? `${orgPath}/branches/${branch.id}/catalog` : null);

  const [lines, setLines] = useState<CartLine[]>([]);
  const [details, setDetails] = useState<OrderDetails>(EMPTY_DETAILS);
  // Clave anti-duplicado del pedido en curso: un reintento al confirmar no crea otro pedido.
  const [orderKey, setOrderKey] = useState(() => crypto.randomUUID());
  const [picking, setPicking] = useState<SellableProduct | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  // Último pedido creado, para cobrarlo (o ver que quedó pagado).
  const [created, setCreated] = useState<PayableOrder | null>(null);
  const [paying, setPaying] = useState(false);
  const confirm = useAction();

  const sellable = useMemo(
    () => buildSellable(branchCatalog.data, products.data, groups.data),
    [branchCatalog.data, products.data, groups.data],
  );

  // Cotización del servidor, con un pequeño retraso para no consultar en cada toque.
  const signature = branch && lines.length > 0 ? JSON.stringify({ branchId: branch.id, items: toOrderItems(lines) }) : null;
  const [quote, setQuote] = useState<{ signature: string; data?: OrderQuote; error?: string } | null>(null);
  useEffect(() => {
    if (!signature || !orgPath) {
      return;
    }
    const { branchId, items } = JSON.parse(signature) as { branchId: string; items: unknown };
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api<OrderQuote>(`${orgPath}/branches/${branchId}/orders/quote`, { method: "POST", body: { items }, signal: controller.signal })
        .then((data) => setQuote({ signature, data }))
        .catch((caught: unknown) => {
          if (!(caught instanceof DOMException && caught.name === "AbortError")) {
            setQuote({ signature, error: caught instanceof ApiError ? caught.message : "No se pudo calcular el total." });
          }
        });
    }, QUOTE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [signature, orgPath]);
  const currentQuote = quote && quote.signature === signature ? quote : null;

  if (!organization) {
    return null;
  }
  const loadError = branches.error ?? categories.error ?? products.error ?? groups.error ?? branchCatalog.error;
  if (loadError) {
    return <Alert tone="error">{loadError}</Alert>;
  }
  if (!branches.data) {
    return <Spinner label="Cargando sucursales…" />;
  }
  if (!branch) {
    return <Alert>No tienes sucursales que estén recibiendo pedidos en este momento.</Alert>;
  }

  function pick(product: SellableProduct) {
    if (product.groups.length > 0) {
      setPicking(product);
      return;
    }
    add(product, [], []);
  }

  function add(product: SellableProduct, optionIds: string[], optionNames: string[]) {
    setLines((current) => addLine(current, { productId: product.id, name: product.name, optionIds, optionNames }, crypto.randomUUID()));
    setPicking(null);
    setCreated(null);
  }

  async function confirmOrder() {
    if (!branch || !orgPath) {
      return;
    }
    const body = {
      type: details.type,
      items: toOrderItems(lines),
      ...(details.type === "DINE_IN" && details.tableLabel.trim() && { tableLabel: details.tableLabel.trim() }),
      ...(details.type === "TAKEAWAY" && details.contactName.trim() && { contactName: details.contactName.trim() }),
      ...(details.type === "TAKEAWAY" && details.contactPhone.trim() && { contactPhone: details.contactPhone.trim() }),
      ...(details.notes.trim() && { notes: details.notes.trim() }),
    };
    const ok = await confirm.run(async () => {
      const order = await api<CreatedOrder>(`${orgPath}/branches/${branch.id}/orders`, {
        method: "POST",
        body,
        headers: { "Idempotency-Key": orderKey },
      });
      setCreated({ id: order.id, number: order.number, total: order.total, paidAmount: 0 });
    });
    if (ok) {
      setLines([]);
      setDetails(EMPTY_DETAILS);
      setOrderKey(crypto.randomUUID());
      setCartOpen(false);
    } else {
      // Puede que algo se haya agotado entretanto: se actualiza la disponibilidad.
      branchCatalog.reload();
    }
  }

  const cart = (
    <CartPanel
      lines={lines}
      quote={currentQuote?.data ?? null}
      quoteError={currentQuote?.error ?? null}
      details={details}
      onDetailsChange={setDetails}
      onQuantity={(key, quantity) => setLines((current) => setQuantity(current, key, quantity))}
      onNotes={(key, notes) => setLines((current) => setNotes(current, key, notes))}
      onRemove={(key) => setLines((current) => removeLine(current, key))}
      onConfirm={() => void confirmOrder()}
      confirming={confirm.pending}
      confirmError={confirm.error}
    />
  );
  const count = itemCount(lines);

  return (
    <div className="flex flex-col gap-4 pb-24 lg:pb-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">Vender</h1>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="pos-branch" className="text-sm font-medium text-slate-800">
            Sucursal
          </label>
          <select
            id="pos-branch"
            value={branch.id}
            disabled={lines.length > 0}
            title={lines.length > 0 ? "Confirma o vacía el pedido para cambiar de sucursal" : undefined}
            onChange={(event) => {
              setChosenBranchId(event.target.value);
              writePreference("pos-branch", event.target.value);
            }}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base disabled:bg-slate-100"
          >
            {sellingBranches.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {created && (
        <Alert tone="success">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Pedido <strong>#{created.number}</strong> por {formatMoney(created.total)}
              {created.paidAmount >= created.total ? " · pagado" : created.paidAmount > 0 ? ` · falta ${formatMoney(created.total - created.paidAmount)}` : " · sin pagar"}
            </span>
            {can(organization, "payments.create") && created.paidAmount < created.total && (
              <Button onClick={() => setPaying(true)}>Cobrar ahora</Button>
            )}
          </div>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_minmax(22rem,26rem)]">
        <div>
          {!branchCatalog.data || !categories.data || !products.data || !groups.data ? (
            <Spinner label="Cargando productos…" />
          ) : (
            <ProductGrid categories={categories.data.filter((category) => category.isActive)} products={sellable} onPick={pick} />
          )}
        </div>
        {/* Pantallas anchas: el pedido siempre visible a la derecha. */}
        <Card className="hidden h-fit p-4 lg:sticky lg:top-4 lg:block">
          <h2 className="mb-4 text-lg font-semibold text-slate-900">Pedido</h2>
          {cart}
        </Card>
      </div>

      {/* Pantallas angostas: barra fija abajo que abre el pedido. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white p-3 lg:hidden">
        <Button onClick={() => setCartOpen(true)} className="min-h-14 w-full text-base" disabled={lines.length === 0}>
          {lines.length === 0
            ? "El pedido está vacío"
            : `Ver pedido (${count}) · ${currentQuote?.data ? formatMoney(currentQuote.data.total) : "…"}`}
        </Button>
      </div>
      {cartOpen && (
        <div className="lg:hidden">
          <Drawer title="Pedido" onClose={() => setCartOpen(false)}>
            {cart}
          </Drawer>
        </div>
      )}

      {paying && created && (
        <PaymentDialog
          organization={organization}
          branchId={branch.id}
          order={created}
          onClose={() => setPaying(false)}
          onPaid={setCreated}
        />
      )}
      {picking && <OptionsDialog product={picking} onClose={() => setPicking(null)} onAdd={(ids, names) => add(picking, ids, names)} />}
    </div>
  );
}

/**
 * Une el catálogo de la sucursal (precio, disponibilidad) con los productos (sus grupos) y los
 * grupos (sus opciones). Solo quedan los productos y opciones a la venta.
 */
function buildSellable(
  catalog: BranchCatalog | undefined,
  products: ProductSummary[] | undefined,
  groups: ModifierGroup[] | undefined,
): SellableProduct[] {
  if (!catalog || !products || !groups) {
    return [];
  }
  const productById = new Map(products.map((product) => [product.id, product]));
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const optionAvailable = new Map(catalog.options.map((option) => [option.optionId, option.isAvailable]));
  return catalog.products
    .filter((item) => item.isActive)
    .map((item) => ({
      id: item.productId,
      categoryId: item.categoryId,
      name: item.name,
      price: item.price,
      isAvailable: item.isAvailable,
      groups: (productById.get(item.productId)?.modifierGroupIds ?? [])
        .map((groupId) => groupById.get(groupId))
        .filter((group): group is ModifierGroup => group !== undefined)
        .map((group) => ({
          id: group.id,
          name: group.name,
          minSelect: group.minSelect,
          maxSelect: group.maxSelect,
          options: group.options
            .filter((option) => option.isActive)
            .map((option) => ({ ...option, isAvailable: optionAvailable.get(option.id) ?? true })),
        })),
    }));
}
