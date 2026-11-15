import type { Metadata } from "next";
import { OptionsManager } from "@/components/catalog/options-manager";

export const metadata: Metadata = { title: "Opciones del catálogo" };

export default function CatalogOptionsPage() {
  return <OptionsManager />;
}
