import type { Metadata } from "next";
import { OrganizationPicker } from "@/components/panel/organization-picker";

export const metadata: Metadata = { title: "Elige tu local" };

export default function PanelIndexPage() {
  return <OrganizationPicker />;
}
