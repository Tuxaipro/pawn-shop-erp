-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "entitlements" JSONB,
ADD COLUMN     "entitlements_fetched_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "branches" ADD COLUMN     "upi_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "upi_payee_name" VARCHAR(100),
ADD COLUMN     "upi_vpa" VARCHAR(100);

-- AlterTable
ALTER TABLE "loan_details" ADD COLUMN     "awaiting_release" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "settlement_mode" VARCHAR(10) NOT NULL DEFAULT 'cash';

-- AlterTable
ALTER TABLE "loan_part_payment" ADD COLUMN     "payment_mode" VARCHAR(10) NOT NULL DEFAULT 'cash';

-- CreateTable
CREATE TABLE "payment_intents" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "loan_id" BIGINT NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "purpose" VARCHAR(20) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "ref_code" VARCHAR(12) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'created',
    "source" VARCHAR(10) NOT NULL DEFAULT 'counter',
    "utr" VARCHAR(40),
    "customer_utr" VARCHAR(40),
    "created_by" INTEGER,
    "submitted_at" TIMESTAMP(3),
    "confirmed_by" INTEGER,
    "confirmed_at" TIMESTAMP(3),
    "reject_reason" VARCHAR(300),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "applied_ref" VARCHAR(40),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_otps" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "mobile" VARCHAR(15) NOT NULL,
    "code_hash" VARCHAR(64) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "ip" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_otps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_handoffs" (
    "id" VARCHAR(40) NOT NULL,
    "tenant_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "purpose" VARCHAR(20) NOT NULL,
    "actor" VARCHAR(120),
    "reason" VARCHAR(300),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_handoffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_intents_tenant_id_status_idx" ON "payment_intents"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "payment_intents_loan_id_idx" ON "payment_intents"("loan_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_intents_tenant_id_ref_code_key" ON "payment_intents"("tenant_id", "ref_code");

-- CreateIndex
CREATE UNIQUE INDEX "payment_intents_branch_id_utr_key" ON "payment_intents"("branch_id", "utr");

-- CreateIndex
CREATE INDEX "portal_otps_tenant_id_mobile_created_at_idx" ON "portal_otps"("tenant_id", "mobile", "created_at");

-- AddForeignKey
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loan_details"("lid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

