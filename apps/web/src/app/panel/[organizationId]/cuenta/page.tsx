import type { Metadata } from "next";
import { SecuritySettings } from "@/components/account/security-settings";

export const metadata: Metadata = { title: "Mi cuenta" };

export default function AccountPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-slate-900">Mi cuenta</h1>
      <SecuritySettings />
    </div>
  );
}
