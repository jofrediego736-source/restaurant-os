"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { useSession } from "./session-provider";
import { SignOutButton } from "./sign-out-button";

/** Si la persona trabaja en un solo local, entra directo; si trabaja en varios, elige. */
export function OrganizationPicker() {
  const { me } = useSession();
  const router = useRouter();
  const only = me.organizations.length === 1 ? me.organizations[0] : null;

  useEffect(() => {
    if (only) {
      router.replace(`/panel/${only.id}`);
    }
  }, [only, router]);

  if (only) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <Spinner label={`Entrando a ${only.name}…`} />
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Hola, {me.name}</h1>
          <p className="text-sm text-slate-600">
            {me.organizations.length === 0 ? "Tu cuenta aún no pertenece a ningún local." : "Elige el local en que vas a trabajar."}
          </p>
        </div>
        <SignOutButton />
      </div>
      {me.organizations.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-700">
            Pide a quien administra tu local que te invite, o{" "}
            <Link href="/registro" className="font-medium text-brand hover:underline">
              registra un local nuevo
            </Link>
            .
          </p>
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {me.organizations.map((organization) => (
            <li key={organization.id}>
              <Link
                href={`/panel/${organization.id}`}
                className="block rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-colors hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"
              >
                <p className="font-semibold text-slate-900">{organization.name}</p>
                <p className="text-sm text-slate-600">{organization.role.name}</p>
                {(organization.status === "SUSPENDED" || organization.membershipStatus === "SUSPENDED") && (
                  <p className="mt-2 text-xs font-medium text-red-700">
                    {organization.status === "SUSPENDED" ? "Local suspendido" : "Tu acceso está suspendido"}
                  </p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
