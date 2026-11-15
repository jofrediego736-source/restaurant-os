import type { Metadata } from "next";
import { PanelHome } from "@/components/panel/panel-home";

export const metadata: Metadata = { title: "Inicio" };

export default function OrganizationHomePage() {
  return <PanelHome />;
}
