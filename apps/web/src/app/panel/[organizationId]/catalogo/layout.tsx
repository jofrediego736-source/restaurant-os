import { CatalogSection } from "@/components/catalog/catalog-section";

export default function CatalogLayout({ children }: LayoutProps<"/panel/[organizationId]/catalogo">) {
  return <CatalogSection>{children}</CatalogSection>;
}
