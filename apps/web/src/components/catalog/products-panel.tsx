"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MoveButtons } from "@/components/ui/move-buttons";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { Category, ProductSummary } from "@/lib/api/types";
import { moveId } from "@/lib/catalog-rules";
import { formatMoney } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import type { ApiData } from "@/lib/use-api-data";

/**
 * La categoría elegida: sus acciones (renombrar, ordenar, archivar, borrar) y sus productos.
 * `onCategoryChanged` recarga la lista de categorías cuando algo de ella cambia. El padre lo
 * monta con key={category.id}, así el formulario de renombrar parte limpio en cada categoría.
 */
export function ProductsPanel({
  organizationId,
  category,
  categories,
  onCategoryChanged,
  onCategoryDeleted,
  onEditProduct,
  onNewProduct,
  products,
}: {
  organizationId: string;
  category: Category;
  categories: Category[];
  onCategoryChanged: (categories?: Category[]) => void;
  onCategoryDeleted: () => void;
  onEditProduct: (product: ProductSummary) => void;
  onNewProduct: () => void;
  /** Productos de la categoría, cargados por el componente padre (que los recarga al guardar). */
  products: ApiData<ProductSummary[]>;
}) {
  const base = `/orgs/${organizationId}/catalog`;
  const { run, pending, error } = useAction();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(category.name);
  const index = categories.findIndex((item) => item.id === category.id);

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await run(async () => {
      await api(`${base}/categories/${category.id}`, { method: "PATCH", body: { name } });
    });
    if (ok) {
      setRenaming(false);
      onCategoryChanged();
    }
  }

  async function moveCategory(direction: -1 | 1) {
    await run(async () => {
      const ids = moveId(
        categories.map((item) => item.id),
        category.id,
        direction,
      );
      onCategoryChanged(await api<Category[]>(`${base}/categories/order`, { method: "PUT", body: { ids } }));
    });
  }

  async function toggleArchived() {
    if (await run(() => api(`${base}/categories/${category.id}`, { method: "PATCH", body: { isActive: !category.isActive } }))) {
      onCategoryChanged();
    }
  }

  async function remove() {
    if (!window.confirm(`¿Borrar la categoría "${category.name}"? Esta acción no se puede deshacer.`)) {
      return;
    }
    if (await run(() => api(`${base}/categories/${category.id}`, { method: "DELETE" }))) {
      onCategoryDeleted();
    }
  }

  async function moveProduct(productId: string, direction: -1 | 1) {
    if (!products.data) {
      return;
    }
    const ids = moveId(
      products.data.map((product) => product.id),
      productId,
      direction,
    );
    await run(async () => {
      products.setData(await api<ProductSummary[]>(`${base}/categories/${category.id}/products/order`, { method: "PUT", body: { ids } }));
    });
  }

  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {renaming ? (
          <form onSubmit={rename} className="flex flex-1 flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1">
              <TextField label="Nombre de la categoría" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required autoFocus />
            </div>
            <Button type="submit" loading={pending}>
              Guardar
            </Button>
            <Button type="button" variant="ghost" onClick={() => setRenaming(false)}>
              Cancelar
            </Button>
          </form>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-slate-900">{category.name}</h2>
              {!category.isActive && <Badge>Archivada</Badge>}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <MoveButtons label={category.name} onMove={moveCategory} isFirst={index === 0} isLast={index === categories.length - 1} disabled={pending} />
              <Button variant="ghost" onClick={() => setRenaming(true)}>
                Renombrar
              </Button>
              <Button variant="ghost" onClick={toggleArchived} disabled={pending}>
                {category.isActive ? "Archivar" : "Reactivar"}
              </Button>
              {category.productCount === 0 && (
                <Button variant="ghost" onClick={remove} disabled={pending}>
                  Borrar
                </Button>
              )}
            </div>
          </>
        )}
      </div>
      {error && <Alert tone="error">{error}</Alert>}

      <div className="flex items-center justify-between border-t border-slate-100 pt-4">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Productos</h3>
        <Button onClick={onNewProduct}>Nuevo producto</Button>
      </div>
      {products.error && <Alert tone="error">{products.error}</Alert>}
      {products.loading && <Spinner label="Cargando productos…" />}
      {products.data && products.data.length === 0 && (
        <p className="text-sm text-slate-600">Esta categoría aún no tiene productos.</p>
      )}
      {products.data && products.data.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {products.data.map((product, position) => (
            <li key={product.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-slate-900">
                  {product.name} {!product.isActive && <Badge>Archivado</Badge>}
                </p>
                <p className="text-sm text-slate-600">{formatMoney(product.price)}</p>
              </div>
              <MoveButtons
                label={product.name}
                onMove={(direction) => void moveProduct(product.id, direction)}
                isFirst={position === 0}
                isLast={position === (products.data?.length ?? 0) - 1}
                disabled={pending}
              />
              <Button variant="secondary" onClick={() => onEditProduct(product)}>
                Editar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
