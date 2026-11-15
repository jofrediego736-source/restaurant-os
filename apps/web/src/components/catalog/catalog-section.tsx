"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { can } from "@/lib/permissions";

/**
 * Pestañas del catálogo. Productos y Opciones exigen catalog.manage. Por sucursal también la usa
 * quien solo tiene catalog.availability (Cocina, Caja): entra directo ahí y solo marca agotados.
 */
export function CatalogSection({ children }: { children: ReactNode }) {
  const organization = useCurrentOrganization();
  const pathname = usePathname();
  const router = useRouter();
  const base = organization ? `/panel/${organization.id}/catalogo` : "";
  const branchTab = `${base}/sucursal`;
  const canManage = organization ? can(organization, "catalog.manage") : false;
  const canAvailability = organization ? can(organization, "catalog.availability") : false;
  const mustRedirect = !canManage && canAvailability && pathname !== branchTab;

  useEffect(() => {
    if (mustRedirect) {
      router.replace(branchTab);
    }
  }, [mustRedirect, branchTab, router]);

  if (!organization) {
    return null;
  }
  if (!canManage && !canAvailability) {
    return <Alert tone="error">No tienes permiso para usar el catálogo.</Alert>;
  }
  if (mustRedirect) {
    return <Spinner />;
  }
  const tabs = [
    ...(canManage
      ? [
          { label: "Productos", href: base },
          { label: "Opciones", href: `${base}/opciones` },
        ]
      : []),
    { label: "Por sucursal", href: branchTab },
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
