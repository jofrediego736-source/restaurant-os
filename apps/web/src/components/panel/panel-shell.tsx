"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import type { MyOrganization } from "@/lib/api/types";
import { canAny } from "@/lib/permissions";
import { useSession } from "./session-provider";
import { SignOutButton } from "./sign-out-button";
import { APP_NAME } from "@/lib/brand";

type NavItem = {
  label: string;
  /** Ruta dentro del local ("" = inicio). */
  path: string;
  /** Permisos de los que basta tener uno; sin ninguno, la sección no aparece en el menú. */
  anyOf?: readonly string[];
};

/**
 * Secciones del panel. Solo se agregan las que ya existen: cada tarea suma la suya
 * (catálogo, punto de venta, caja, administración…).
 */
const NAV_ITEMS: readonly NavItem[] = [
  { label: "Inicio", path: "" },
  { label: "Vender", path: "vender", anyOf: ["orders.create"] },
  { label: "Pedidos", path: "pedidos", anyOf: ["orders.view"] },
  { label: "Cocina", path: "cocina", anyOf: ["orders.view"] },
  { label: "Caja", path: "caja", anyOf: ["cash.operate", "cash.view"] },
  { label: "Reportes", path: "reportes", anyOf: ["reports.view"] },
  { label: "Catálogo", path: "catalogo", anyOf: ["catalog.manage", "catalog.availability"] },
  { label: "Ajustes", path: "ajustes", anyOf: ["branches.manage", "organization.manage", "payment_methods.manage", "members.manage", "roles.manage", "audit.view"] },
];

/** El local de la URL, si la persona pertenece a él. */
export function useCurrentOrganization(): MyOrganization | undefined {
  const { me } = useSession();
  const { organizationId } = useParams<{ organizationId: string }>();
  return me.organizations.find((organization) => organization.id === organizationId);
}

/** Estructura del panel de un local: menú lateral según permisos y encabezado. */
export function PanelShell({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const pathname = usePathname();
  const organization = useCurrentOrganization();

  if (!organization) {
    return (
      <Blocked message="No encontramos ese local entre los tuyos." showSwitch={me.organizations.length > 0} />
    );
  }
  if (organization.status === "SUSPENDED") {
    return <Blocked message={`Este local está suspendido. Contacta a ${APP_NAME} para más información.`} showSwitch />;
  }
  if (organization.membershipStatus === "SUSPENDED") {
    return <Blocked message="Tu acceso a este local está suspendido. Habla con quien lo administra." showSwitch />;
  }

  const base = `/panel/${organization.id}`;
  const items = NAV_ITEMS.filter((item) => !item.anyOf || canAny(organization, item.anyOf));

  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <aside className="border-b border-slate-200 bg-white md:w-60 md:border-r md:border-b-0">
        <div className="px-5 py-4">
          <p className="text-sm font-bold text-brand">{APP_NAME}</p>
          <p className="mt-1 truncate font-semibold text-slate-900">{organization.name}</p>
          <p className="text-xs text-slate-500">{organization.role.name}</p>
        </div>
        <nav aria-label="Secciones del panel" className="px-3 pb-4">
          <ul className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
            {items.map((item) => {
              const href = item.path ? `${base}/${item.path}` : base;
              const active = item.path ? pathname.startsWith(href) : pathname === base;
              return (
                <li key={item.label}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`block rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap ${active ? "bg-brand-soft text-brand" : "text-slate-700 hover:bg-slate-100"}`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
      <div className="flex flex-1 flex-col">
        <header className="flex items-center justify-end gap-3 border-b border-slate-200 bg-white px-5 py-3">
          {me.organizations.length > 1 && (
            <Link href="/panel" className="text-sm font-medium text-slate-700 hover:text-brand">
              Cambiar de local
            </Link>
          )}
          <Link
            href={`${base}/cuenta`}
            aria-current={pathname === `${base}/cuenta` ? "page" : undefined}
            className="text-sm font-medium text-slate-700 hover:text-brand"
          >
            <span className="hidden sm:inline">{me.name} · </span>Mi cuenta
          </Link>
          <SignOutButton />
        </header>
        <main className="flex-1 p-5 md:p-8">{children}</main>
      </div>
    </div>
  );
}

function Blocked({ message, showSwitch }: { message: string; showSwitch: boolean }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4">
      <Alert tone="error">{message}</Alert>
      <div className="flex justify-between gap-3">
        {showSwitch && (
          <Link href="/panel" className="text-sm font-medium text-brand hover:underline">
            Ver mis locales
          </Link>
        )}
        <SignOutButton />
      </div>
    </main>
  );
}
