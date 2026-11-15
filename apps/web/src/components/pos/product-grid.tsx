"use client";

import { useState } from "react";
import type { Category } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";
import type { SellableProduct } from "./types";

/** Categorías en pestañas y productos en botones grandes. Los agotados no se pueden tocar. */
export function ProductGrid({
  categories,
  products,
  onPick,
}: {
  categories: Category[];
  products: SellableProduct[];
  onPick: (product: SellableProduct) => void;
}) {
  const visible = categories.filter((category) => products.some((product) => product.categoryId === category.id));
  const [chosenId, setChosenId] = useState<string | null>(null);
  const current = visible.find((category) => category.id === chosenId) ?? visible[0];

  if (!current) {
    return <p className="text-sm text-slate-600">No hay productos a la venta en esta sucursal.</p>;
  }
  const list = products.filter((product) => product.categoryId === current.id);

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Categorías" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {visible.map((category) => {
          const selected = category.id === current.id;
          return (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setChosenId(category.id)}
              className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-medium ${selected ? "bg-brand text-white" : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"}`}
            >
              {category.name}
            </button>
          );
        })}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3" aria-label={`Productos de ${current.name}`}>
        {list.map((product) => (
          <li key={product.id}>
            <button
              type="button"
              disabled={!product.isAvailable}
              onClick={() => onPick(product)}
              className="flex h-full min-h-24 w-full flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-colors hover:border-brand focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60"
            >
              <span className="font-medium leading-snug text-slate-900">{product.name}</span>
              <span className="text-sm text-slate-600">{product.isAvailable ? formatMoney(product.price) : "Agotado"}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
