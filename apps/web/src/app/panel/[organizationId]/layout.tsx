import { PanelShell } from "@/components/panel/panel-shell";

export default function OrganizationLayout({ children }: LayoutProps<"/panel/[organizationId]">) {
  return <PanelShell>{children}</PanelShell>;
}
