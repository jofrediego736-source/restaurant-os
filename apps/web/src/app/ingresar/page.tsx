import type { Metadata } from "next";
import { AuthLayout } from "@/components/auth/auth-layout";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Ingresar" };

export default function SignInPage() {
  return (
    <AuthLayout title="Ingresar" subtitle="Accede al panel de tu local.">
      <SignInForm />
    </AuthLayout>
  );
}
