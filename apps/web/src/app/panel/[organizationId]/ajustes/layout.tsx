import { SettingsSection } from "@/components/settings/settings-section";

export default function SettingsLayout({ children }: LayoutProps<"/panel/[organizationId]/ajustes">) {
  return <SettingsSection>{children}</SettingsSection>;
}
