-- CreateTable
CREATE TABLE "branch_products" (
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "price" INTEGER,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branch_products_pkey" PRIMARY KEY ("branch_id","product_id")
);

-- CreateTable
CREATE TABLE "branch_modifier_options" (
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "option_id" UUID NOT NULL,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branch_modifier_options_pkey" PRIMARY KEY ("branch_id","option_id")
);

-- CreateIndex
CREATE INDEX "branch_products_organization_id_product_id_idx" ON "branch_products"("organization_id", "product_id");

-- CreateIndex
CREATE INDEX "branch_modifier_options_organization_id_option_id_idx" ON "branch_modifier_options"("organization_id", "option_id");

-- AddForeignKey
ALTER TABLE "branch_products" ADD CONSTRAINT "branch_products_organization_id_branch_id_fkey" FOREIGN KEY ("organization_id", "branch_id") REFERENCES "branches"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_products" ADD CONSTRAINT "branch_products_organization_id_product_id_fkey" FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_modifier_options" ADD CONSTRAINT "branch_modifier_options_organization_id_branch_id_fkey" FOREIGN KEY ("organization_id", "branch_id") REFERENCES "branches"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_modifier_options" ADD CONSTRAINT "branch_modifier_options_organization_id_option_id_fkey" FOREIGN KEY ("organization_id", "option_id") REFERENCES "modifier_options"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
