"use client";

import { useState, type FormEvent } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api/client";
import type { Branch, BranchCatalog, Category, ModifierGroup } from "@/lib/api/types";
import { parseAmount } from "@/lib/catalog-rules";
import { formatMoney } from "@/lib/format";
import { can } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";

type BranchProduct = BranchCatalog["products"][number];

/**
 * Pestaña Por sucursal: precio propio (catalog.manage) y agotados (catalog.availability o
 * catalog.manage), solo en las sucursales asignadas. Los interruptores cambian al instante; si la
 * API rechaza el cambio, vuelven a su estado anterior.
 */
export function BranchCatalogManager() {
  const organization = useCurrentOrganization();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const branches = useApiData<Branch[]>(orgPath && `${orgPath}/branches`);
  const categories = useApiData<Category[]>(orgPath && `${orgPath}/catalog/categories`);
  const groups = useApiData<ModifierGroup[]>(orgPath && `${orgPath}/catalog/modifier-groups`);
  const [chosenBranchId, setChosenBranchId] = useState<string | null>(null);
  const activeBranches = branches.data?.filter((branch) => branch.isActive) ?? [];
  const branch = activeBranches.find((item) => item.id === chosenBranchId) ?? activeBranches[0] ?? null;
  const catalogPath = orgPath && branch ? `${orgPath}/branches/${branch.id}/catalog` : null;
  const catalog = useApiData<BranchCatalog>(catalogPath);
  const { run, error } = useAction();

  if (!organization) {
    return null;
  }
  const canEditPrices = can(organization, "catalog.manage");
  const loadError = branches.error ?? categories.error ?? groups.error ?? catalog.error;
  if (loadError) {
    return <Alert tone="error">{loadError}</Alert>;
  }
  if (!branches.data) {
    return <Spinner label="Cargando sucursales…" />;
  }
  if (!branch) {
    return <Alert>No tienes sucursales activas asignadas.</Alert>;
  }

  /** Cambio inmediato en pantalla; si la API lo rechaza, se restaura lo anterior. */
  async function change(optimistic: (current: BranchCatalog) => BranchCatalog, request: () => Promise<BranchCatalog>) {
    const previous = catalog.data;
    if (!previous) {
      return;
    }
    catalog.setData(optimistic(previous));
    const ok = await run(async () => catalog.setData(await request()));
    if (!ok) {
      catalog.setData(previous);
    }
  }

  function setProductAvailable(product: BranchProduct, isAvailable: boolean) {
    void change(
      (current) => ({
        ...current,
        products: current.products.map((item) => (item.productId === product.productId ? { ...item, isAvailable } : item)),
      }),
      () => api<BranchCatalog>(`${catalogPath}/products/${product.productId}`, { method: "PATCH", body: { isAvailable } }),
    );
  }

  function setOptionAvailable(optionId: string, isAvailable: boolean) {
    void change(
      (current) => ({
        ...current,
        options: current.options.map((item) => (item.optionId === optionId ? { ...item, isAvailable } : item)),
      }),
      () => api<BranchCatalog>(`${catalogPath}/options/${optionId}`, { method: "PATCH", body: { isAvailable } }),
    );
  }

  async function setBranchPrice(product: BranchProduct, price: number | null) {
    await run(async () => {
      catalog.setData(await api<BranchCatalog>(`${catalogPath}/products/${product.productId}`, { method: "PATCH", body: { price } }));
    });
  }

  // Solo lo que está a la venta: lo archivado no se ofrece en ninguna sucursal.
  const products = catalog.data?.products.filter((product) => product.isActive) ?? [];
  const options = catalog.data?.options.filter((option) => option.isActive) ?? [];
  const categoryName = new Map((categories.data ?? []).map((category) => [category.id, category.name]));
  const groupName = new Map((groups.data ?? []).map((group) => [group.id, group.name]));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5 sm:max-w-xs">
        <label htmlFor="branch-select" className="text-sm font-medium text-slate-800">
          Sucursal
        </label>
        <select
          id="branch-select"
          value={branch.id}
          onChange={(event) => setChosenBranchId(event.target.value)}
          className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base"
        >
          {activeBranches.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {catalog.loading && <Spinner label="Cargando el catálogo de la sucursal…" />}

      {catalog.data && (
        <>
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Productos</h2>
            {products.length === 0 ? (
              <p className="text-sm text-slate-600">No hay productos a la venta.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {products.map((product, index) => {
                  const showCategory = index === 0 || products[index - 1].categoryId !== product.categoryId;
                  return (
                    <li key={product.productId} className="py-2">
                      {showCategory && (
                        <p className="mb-2 mt-2 text-xs font-semibold uppercase tracking-wide text-brand">
                          {categoryName.get(product.categoryId) ?? "Categoría"}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="min-w-40 flex-1">
                          <p className="font-medium text-slate-900">{product.name}</p>
                          <p className="text-sm text-slate-600">
                            {formatMoney(product.price)}
                            {product.branchPrice !== null && (
                              <span className="text-slate-500"> · base {formatMoney(product.basePrice)}</span>
                            )}
                          </p>
                        </div>
                        {canEditPrices && (
                          <BranchPriceForm key={`${product.productId}-${product.branchPrice}`} product={product} onSave={setBranchPrice} />
                        )}
                        <Switch
                          checked={product.isAvailable}
                          onChange={(value) => setProductAvailable(product, value)}
                          label={`Disponibilidad de ${product.name}`}
                          onText="Disponible"
                          offText="Agotado"
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Opciones</h2>
            {options.length === 0 ? (
              <p className="text-sm text-slate-600">No hay opciones a la venta.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {options.map((option) => (
                  <li key={option.optionId} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <p className="text-sm text-slate-900">
                      {option.name} <span className="text-slate-500">· {groupName.get(option.groupId) ?? "Grupo"}</span>
                    </p>
                    <Switch
                      checked={option.isAvailable}
                      onChange={(value) => setOptionAvailable(option.optionId, value)}
                      label={`Disponibilidad de ${option.name}`}
                      onText="Disponible"
                      offText="Agotada"
                    />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

/** Precio propio de la sucursal. Vacío = usar el precio base. */
function BranchPriceForm({
  product,
  onSave,
}: {
  product: BranchProduct;
  onSave: (product: BranchProduct, price: number | null) => Promise<void>;
}) {
  const [text, setText] = useState(product.branchPrice === null ? "" : String(product.branchPrice));
  const [saving, setSaving] = useState(false);
  const price = text.trim() === "" ? null : parseAmount(text);
  const invalid = text.trim() !== "" && price === null;
  const changed = price !== product.branchPrice;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalid || !changed) {
      return;
    }
    setSaving(true);
    await onSave(product, price);
    setSaving(false);
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <label className="sr-only" htmlFor={`price-${product.productId}`}>
        Precio de {product.name} en esta sucursal
      </label>
      <input
        id={`price-${product.productId}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        inputMode="numeric"
        placeholder={`Base ${formatMoney(product.basePrice)}`}
        aria-invalid={invalid || undefined}
        className={`min-h-11 w-36 rounded-lg border px-3 text-sm ${invalid ? "border-red-500" : "border-slate-300"}`}
      />
      <Button type="submit" variant="secondary" loading={saving} disabled={invalid || !changed}>
        {price === null && product.branchPrice !== null ? "Usar base" : "Guardar"}
      </Button>
    </form>
  );
}
