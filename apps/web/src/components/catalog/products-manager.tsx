"use client";

import { useState } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import type { Category, ModifierGroup, ProductSummary } from "@/lib/api/types";
import { useApiData } from "@/lib/use-api-data";
import { CategoriesList } from "./categories-list";
import { ProductForm } from "./product-form";
import { ProductsPanel } from "./products-panel";

/** Pestaña Productos: categorías a la izquierda, productos de la elegida a la derecha. */
export function ProductsManager() {
  const organization = useCurrentOrganization();
  const base = organization ? `/orgs/${organization.id}/catalog` : null;
  const categories = useApiData<Category[]>(base && `${base}/categories`);
  const groups = useApiData<ModifierGroup[]>(base && `${base}/modifier-groups`);
  const [chosenId, setChosenId] = useState<string | null>(null);
  // null = cerrado; "new" = producto nuevo; un producto = editarlo.
  const [editing, setEditing] = useState<ProductSummary | "new" | null>(null);

  // La categoría elegida, o la primera si aún no se eligió (o si la elegida se borró).
  const selected = categories.data?.find((category) => category.id === chosenId) ?? categories.data?.[0] ?? null;
  const products = useApiData<ProductSummary[]>(base && selected ? `${base}/products?categoryId=${selected.id}` : null);

  if (!organization) {
    return null;
  }
  if (categories.error) {
    return <Alert tone="error">{categories.error}</Alert>;
  }
  if (!categories.data) {
    return <Spinner label="Cargando el catálogo…" />;
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <CategoriesList
        organizationId={organization.id}
        categories={categories.data}
        selectedId={selected?.id ?? null}
        onSelect={setChosenId}
        onCreated={(category) => {
          setChosenId(category.id);
          categories.reload();
        }}
      />
      {selected ? (
        <ProductsPanel
          key={selected.id}
          organizationId={organization.id}
          category={selected}
          categories={categories.data}
          products={products}
          onCategoryChanged={(updated) => (updated ? categories.setData(updated) : categories.reload())}
          onCategoryDeleted={() => {
            setChosenId(null);
            categories.reload();
          }}
          onEditProduct={setEditing}
          onNewProduct={() => setEditing("new")}
        />
      ) : (
        <p className="text-sm text-slate-600">Crea una categoría para empezar a agregar productos.</p>
      )}
      {editing && selected && (
        <ProductForm
          organizationId={organization.id}
          product={editing === "new" ? null : editing}
          defaultCategoryId={selected.id}
          categories={categories.data}
          groups={groups.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            products.reload();
            categories.reload(); // La cantidad de productos por categoría cambia.
          }}
        />
      )}
    </div>
  );
}
