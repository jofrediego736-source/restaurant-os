import type { Metadata } from "next";
import { CashScreen } from "@/components/cash/cash-screen";

export const metadata: Metadata = { title: "Caja" };

export default function CashPage() {
  return <CashScreen />;
}
