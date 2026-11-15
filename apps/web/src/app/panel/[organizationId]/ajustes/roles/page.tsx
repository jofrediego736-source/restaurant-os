import type { Metadata } from "next";
import { RolesManager } from "@/components/settings/roles-manager";

export const metadata: Metadata = { title: "Roles" };

export default function RolesSettingsPage() {
  return <RolesManager />;
}
