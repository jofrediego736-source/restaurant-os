import type { Metadata } from "next";
import { BranchCatalogManager } from "@/components/catalog/branch-catalog-manager";

export const metadata: Metadata = { title: "Catálogo por sucursal" };

export default function BranchCatalogPage() {
  return <BranchCatalogManager />;
}
