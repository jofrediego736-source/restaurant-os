import type { Metadata } from "next";
import { ProductsManager } from "@/components/catalog/products-manager";

export const metadata: Metadata = { title: "Catálogo" };

export default function CatalogProductsPage() {
  return <ProductsManager />;
}
