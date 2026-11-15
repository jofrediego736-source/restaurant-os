"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { Category } from "@/lib/api/types";
import { useAction } from "@/lib/use-action";

/** Lista de categorías para elegir una, con el formulario para crear otra al final. */
export function CategoriesList({
  organizationId,
  categories,
  selectedId,
  onSelect,
  onCreated,
}: {
  organizationId: string;
  categories: Category[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreated: (category: Category) => void;
}) {
  const [name, setName] = useState("");
  const { run, pending, error } = useAction();

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async () => {
      const category = await api<Category>(`/orgs/${organizationId}/catalog/categories`, { method: "POST", body: { name } });
      setName("");
      onCreated(category);
    });
  }

  return (
    <Card className="flex flex-col gap-4 p-4">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Categorías</h2>
      {categories.length === 0 ? (
        <p className="text-sm text-slate-600">Aún no hay categorías. Crea la primera, por ejemplo &quot;Rolls&quot; o &quot;Bebidas&quot;.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {categories.map((category) => {
            const selected = category.id === selectedId;
            return (
              <li key={category.id}>
                <button
                  type="button"
                  onClick={() => onSelect(category.id)}
                  aria-current={selected ? "true" : undefined}
                  className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-sm ${selected ? "bg-brand-soft font-semibold text-brand" : "text-slate-800 hover:bg-slate-100"}`}
                >
                  <span className="truncate">{category.name}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    {!category.isActive && <Badge>Archivada</Badge>}
                    <span className="text-xs text-slate-500">{category.productCount}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <form onSubmit={create} className="flex flex-col gap-2 border-t border-slate-100 pt-4">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Nueva categoría" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
        <Button type="submit" variant="secondary" loading={pending} disabled={name.trim() === ""}>
          Agregar categoría
        </Button>
      </form>
    </Card>
  );
}
