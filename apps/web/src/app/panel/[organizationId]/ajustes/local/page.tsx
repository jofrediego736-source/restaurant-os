import type { Metadata } from "next";
import { OrganizationSettingsForm } from "@/components/settings/organization-settings";

export const metadata: Metadata = { title: "Datos del local" };

export default function OrganizationSettingsPage() {
  return <OrganizationSettingsForm />;
}
