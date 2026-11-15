import type { Metadata } from "next";
import { PointOfSale } from "@/components/pos/point-of-sale";

export const metadata: Metadata = { title: "Vender" };

export default function SellPage() {
  return <PointOfSale />;
}
