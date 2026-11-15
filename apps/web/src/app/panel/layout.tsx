import { SessionProvider } from "@/components/panel/session-provider";

export default function PanelLayout({ children }: LayoutProps<"/panel">) {
  return <SessionProvider>{children}</SessionProvider>;
}
