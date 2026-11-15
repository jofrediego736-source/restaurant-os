import type { Metadata } from "next";
import { Suspense } from "react";
import { AcceptInvitation } from "@/components/auth/accept-invitation";
import { AuthLayout } from "@/components/auth/auth-layout";
import { Spinner } from "@/components/ui/spinner";

export const metadata: Metadata = { title: "Invitación" };

/**
 * El enlace de la invitación solo se conoce al abrir la página: con Suspense, el marco se genera
 * en el build y la invitación se carga en el navegador.
 */
export default function InvitationPage() {
  return (
    <AuthLayout title="Te invitaron a un local">
      <Suspense fallback={<Spinner label="Cargando la invitación…" />}>
        <AcceptInvitation />
      </Suspense>
    </AuthLayout>
  );
}
