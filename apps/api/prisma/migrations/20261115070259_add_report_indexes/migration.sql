-- CreateIndex
CREATE INDEX "order_payments_organization_id_created_at_idx" ON "order_payments"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_organization_id_business_date_idx" ON "orders"("organization_id", "business_date");
