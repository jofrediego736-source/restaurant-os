"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { MoveButtons } from "@/components/ui/move-buttons";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { Category, ModifierGroup, ProductSummary } from "@/lib/api/types";
import { moveId, parseAmount, selectionRule } from "@/lib/catalog-rules";
import { formatMoney } from "@/lib/format";
import { useAction } from "@/lib/use-action";

/**
 * Crear o editar un producto: datos, categoría, archivado y los grupos de opciones que ofrece
 * (en orden). Los grupos se guardan aparte, después del producto.
 */
export function ProductForm({
  organizationId,
  product,
  defaultCategoryId,
  categories,
  groups,
  onClose,
  onSaved,
}: {
  organizationId: string;
  /** null = producto nuevo. */
  product: ProductSummary | null;
  defaultCategoryId: string;
  categories: Category[];
  groups: ModifierGroup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const base = `/orgs/${organizationId}/catalog`;
  const [name, setName] = useState(product?.name ?? "");
  const [priceText, setPriceText] = useState(product ? String(product.price) : "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? defaultCategoryId);
  const [isActive, setIsActive] = useState(product?.isActive ?? true);
  const [groupIds, setGroupIds] = useState<string[]>(product?.modifierGroupIds ?? []);
  const { run, pending, error } = useAction();
  const price = parseAmount(priceText);
  const groupsById = new Map(groups.map((group) => [group.id, group]));

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (price === null) {
      return;
    }
    const body = { name, price, description, sku, categoryId };
    const ok = await run(async () => {
      const saved = product
        ? await api<{ id: string }>(`${base}/products/${product.id}`, { method: "PATCH", body: { ...body, isActive } })
        : await api<{ id: string }>(`${base}/products`, { method: "POST", body });
      const previous = product?.modifierGroupIds ?? [];
      if (JSON.stringify(previous) !== JSON.stringify(groupIds)) {
        await api(`${base}/products/${saved.id}/modifier-groups`, { method: "PUT", body: { groupIds } });
      }
    });
    if (ok) {
      onSaved();
    }
  }

  function toggleGroup(id: string) {
    setGroupIds((current) => (current.includes(id) ? current.filter((groupId) => groupId !== id) : [...current, id]));
  }

  return (
    <Drawer title={product ? `Editar ${product.name}` : "Nuevo producto"} onClose={onClose}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Nombre" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} autoFocus />
        <TextField
          label="Precio (pesos, IVA incluido)"
          value={priceText}
          onChange={(event) => setPriceText(event.target.value)}
          inputMode="numeric"
          required
          hint={price !== null ? `Se mostrará como ${formatMoney(price)}` : "Solo números, sin decimales. Ejemplo: 4990"}
          error={priceText !== "" && price === null ? "Escribe el precio en pesos, sin decimales" : undefined}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="product-description" className="text-sm font-medium text-slate-800">
            Descripción (opcional)
          </label>
          <textarea
            id="product-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={1000}
            rows={3}
            className="rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </div>
        <TextField label="SKU (opcional)" value={sku} onChange={(event) => setSku(event.target.value)} maxLength={64} hint="Código interno, único en el local." />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="product-category" className="text-sm font-medium text-slate-800">
            Categoría
          </label>
          <select
            id="product-category"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base"
          >
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
                {!category.isActive ? " (archivada)" : ""}
              </option>
            ))}
          </select>
        </div>
        {product && (
          <label className="flex min-h-11 items-center gap-3 text-sm text-slate-800">
            <input type="checkbox" checked={!isActive} onChange={(event) => setIsActive(!event.target.checked)} className="size-5" />
            Archivado (no se ofrece a la venta)
          </label>
        )}

        <fieldset className="flex flex-col gap-2 rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium text-slate-800">Grupos de opciones</legend>
          {groups.length === 0 ? (
            <p className="text-sm text-slate-600">Aún no hay grupos. Créalos en la pestaña Opciones (por ejemplo, &quot;Tamaño&quot;).</p>
          ) : (
            <>
              {groupIds.length > 0 && (
                <ol className="flex flex-col gap-1">
                  {groupIds.map((id, position) => {
                    const group = groupsById.get(id);
                    return (
                      <li key={id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2">
                        <span className="flex-1 text-sm">
                          {group?.name ?? "Grupo"}{" "}
                          {group && <span className="text-slate-500">· {selectionRule(group.minSelect, group.maxSelect)}</span>}
                        </span>
                        <MoveButtons
                          label={group?.name ?? "grupo"}
                          onMove={(direction) => setGroupIds((current) => moveId(current, id, direction))}
                          isFirst={position === 0}
                          isLast={position === groupIds.length - 1}
                        />
                      </li>
                    );
                  })}
                </ol>
              )}
              <ul className="flex flex-col">
                {groups.map((group) => (
                  <li key={group.id}>
                    <label className="flex min-h-11 items-center gap-3 text-sm text-slate-800">
                      <input type="checkbox" checked={groupIds.includes(group.id)} onChange={() => toggleGroup(group.id)} className="size-5" />
                      {group.name}
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        </fieldset>

        <div className="flex gap-2">
          <Button type="submit" loading={pending} disabled={name.trim() === "" || price === null}>
            Guardar
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
