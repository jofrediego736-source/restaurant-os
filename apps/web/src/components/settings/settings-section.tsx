"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { can } from "@/lib/permissions";

/** Pestañas de Ajustes. Cada una exige su permiso; quien entra a una que no puede usar va a la primera que sí. */
export function SettingsSection({ children }: { children: ReactNode }) {
  const organization = useCurrentOrganization();
  const pathname = usePathname();
  const router = useRouter();
  const base = organization ? `/panel/${organization.id}/ajustes` : "";
  const tabs = organization
    ? [
        { label: "Sucursales", href: base, permission: "branches.manage" },
        { label: "Local", href: `${base}/local`, permission: "organization.manage" },
        { label: "Medios de pago", href: `${base}/medios-de-pago`, permission: "payment_methods.manage" },
        { label: "Personal", href: `${base}/personal`, permission: "members.manage" },
        { label: "Roles", href: `${base}/roles`, permission: "roles.manage" },
        { label: "Actividad", href: `${base}/actividad`, permission: "audit.view" },
      ].filter((tab) => can(organization, tab.permission))
    : [];
  const current = tabs.find((tab) => tab.href === pathname);
  const redirectTo = !current && tabs.length > 0 ? tabs[0].href : null;

  useEffect(() => {
    if (redirectTo) {
      router.replace(redirectTo);
    }
  }, [redirectTo, router]);

  if (!organization) {
    return null;
  }
  if (tabs.length === 0) {
    return <Alert tone="error">No tienes permiso para cambiar los ajustes del local.</Alert>;
  }
  if (redirectTo) {
    return <Spinner />;
  }
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Ajustes</h1>
        <nav aria-label="Secciones de ajustes" className="mt-4 flex gap-1 overflow-x-auto border-b border-slate-200">
          {tabs.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`-mb-px shrink-0 border-b-2 px-4 py-2 text-sm font-medium ${active ? "border-brand text-brand" : "border-transparent text-slate-600 hover:text-slate-900"}`}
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
