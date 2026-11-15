import type { Metadata } from "next";
import { AuthLayout } from "@/components/auth/auth-layout";
import { SignUpForm } from "./sign-up-form";

export const metadata: Metadata = { title: "Registrar un local" };

export default function SignUpPage() {
  return (
    <AuthLayout title="Registrar un local" subtitle="Crea tu local y tu cuenta de Dueño.">
      <SignUpForm />
    </AuthLayout>
  );
}
