import { Badge } from "@/components/ui/badge";
import type { OrderPaymentStatus, OrderStatus } from "@/lib/api/types";
import { PAYMENT_LABEL, STATUS_LABEL } from "@/lib/orders";

export function StatusBadge({ status }: { status: OrderStatus }) {
  const tone = status === "READY" ? "success" : status === "RECEIVED" || status === "PREPARING" ? "warning" : "neutral";
  return <Badge tone={tone}>{STATUS_LABEL[status]}</Badge>;
}

export function PaymentBadge({ status }: { status: OrderPaymentStatus }) {
  return <Badge tone={status === "PAID" ? "success" : "warning"}>{PAYMENT_LABEL[status]}</Badge>;
}
