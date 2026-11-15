import type { Metadata } from "next";
import { ActivityLog } from "@/components/settings/activity-log";

export const metadata: Metadata = { title: "Actividad" };

export default function ActivitySettingsPage() {
  return <ActivityLog />;
}
