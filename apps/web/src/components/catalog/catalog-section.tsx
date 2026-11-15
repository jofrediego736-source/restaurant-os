"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { can } from "@/lib/permissions";

/** Pestañas del catálogo. Editar productos y opciones exige catalog.manage. */
export function CatalogSection({ children }: { children: ReactNode }) {
  const organization = useCurrentOrganization();
  const pathname = usePathname();
  if (!organization) {
    return null;
  }
  if (!can(organization, "catalog.manage")) {
    return <Alert tone="error">No tienes permiso para editar el catálogo.</Alert>;
  }
  const base = `/panel/${organization.id}/catalogo`;
  const tabs = [
    { label: "Productos", href: base },
    { label: "Opciones", href: `${base}/opciones` },
  ];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Catálogo</h1>
        <nav aria-label="Secciones del catálogo" className="mt-4 flex gap-1 border-b border-slate-200">
          {tabs.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${active ? "border-brand text-brand" : "border-transparent text-slate-600 hover:text-slate-900"}`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>
      {children}
    </div>
  );
}
