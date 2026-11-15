-- CreateEnum
CREATE TYPE "CashSessionStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "CashMovementType" AS ENUM ('IN', 'OUT');

-- AlterTable
ALTER TABLE "order_payments" ADD COLUMN     "cash_session_id" UUID;

-- CreateTable
CREATE TABLE "cash_registers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cash_registers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_sessions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "status" "CashSessionStatus" NOT NULL DEFAULT 'OPEN',
    "open_register_id" UUID,
    "opening_float" INTEGER NOT NULL,
    "opening_notes" VARCHAR(300),
    "opened_by_user_id" UUID,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "type" "CashMovementType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_registers_organization_id_branch_id_idx" ON "cash_registers"("organization_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_registers_branch_id_name_key" ON "cash_registers"("branch_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "cash_registers_organization_id_id_key" ON "cash_registers"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_sessions_open_register_id_key" ON "cash_sessions"("open_register_id");

-- CreateIndex
CREATE INDEX "cash_sessions_organization_id_register_id_id_idx" ON "cash_sessions"("organization_id", "register_id", "id");

-- CreateIndex
CREATE INDEX "cash_sessions_organization_id_branch_id_status_idx" ON "cash_sessions"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "cash_sessions_organization_id_id_key" ON "cash_sessions"("organization_id", "id");

-- CreateIndex
CREATE INDEX "cash_movements_organization_id_session_id_idx" ON "cash_movements"("organization_id", "session_id");

-- CreateIndex
CREATE INDEX "order_payments_cash_session_id_idx" ON "order_payments"("cash_session_id");

-- AddForeignKey
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_cash_session_id_fkey" FOREIGN KEY ("cash_session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_organization_id_branch_id_fkey" FOREIGN KEY ("organization_id", "branch_id") REFERENCES "branches"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_organization_id_branch_id_fkey" FOREIGN KEY ("organization_id", "branch_id") REFERENCES "branches"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_organization_id_register_id_fkey" FOREIGN KEY ("organization_id", "register_id") REFERENCES "cash_registers"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_opened_by_user_id_fkey" FOREIGN KEY ("opened_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_organization_id_session_id_fkey" FOREIGN KEY ("organization_id", "session_id") REFERENCES "cash_sessions"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Datos: cada sucursal que ya existía recibe su primera caja ("Caja 1"), igual que las nuevas.
-- (Agregado a mano: Prisma solo genera los cambios de estructura.)
INSERT INTO "cash_registers" ("id", "organization_id", "branch_id", "name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), b."organization_id", b."id", 'Caja 1', true, now(), now()
FROM "branches" b
WHERE NOT EXISTS (SELECT 1 FROM "cash_registers" r WHERE r."branch_id" = b."id");
