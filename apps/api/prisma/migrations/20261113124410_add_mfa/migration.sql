-- CreateTable
CREATE TABLE "mfa_authenticators" (
    "user_id" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "confirmed" BOOLEAN NOT NULL,
    "pending_secret" TEXT,
    "last_used_step" INTEGER,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mfa_authenticators_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "mfa_recovery_codes" (
    "user_id" TEXT NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "mfa_recovery_codes_pkey" PRIMARY KEY ("user_id","hash")
);

-- CreateTable
CREATE TABLE "mfa_failures" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mfa_failures_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mfa_failures_user_id_at_idx" ON "mfa_failures"("user_id", "at");
