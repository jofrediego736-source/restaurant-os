import type { Metadata } from "next";
import { MembersManager } from "@/components/settings/members-manager";

export const metadata: Metadata = { title: "Personal" };

export default function MembersSettingsPage() {
  return <MembersManager />;
}
