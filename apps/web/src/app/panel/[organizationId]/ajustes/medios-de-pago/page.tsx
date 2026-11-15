import type { Metadata } from "next";
import { PaymentMethodsManager } from "@/components/settings/payment-methods-manager";

export const metadata: Metadata = { title: "Medios de pago" };

export default function PaymentMethodsSettingsPage() {
  return <PaymentMethodsManager />;
}
