import type { Metadata } from "next";
import { BranchesManager } from "@/components/settings/branches-manager";

export const metadata: Metadata = { title: "Sucursales" };

export default function BranchesSettingsPage() {
  return <BranchesManager />;
}
