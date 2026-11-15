-- AlterTable
ALTER TABLE "cash_sessions" ADD COLUMN     "cash_left_in_drawer" INTEGER,
ADD COLUMN     "closed_at" TIMESTAMPTZ(3),
ADD COLUMN     "closed_by_user_id" UUID,
ADD COLUMN     "closing_notes" VARCHAR(500),
ADD COLUMN     "counted_cash" INTEGER,
ADD COLUMN     "difference" INTEGER,
ADD COLUMN     "expected_cash" INTEGER,
ADD COLUMN     "summary" JSONB;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_closed_by_user_id_fkey" FOREIGN KEY ("closed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
