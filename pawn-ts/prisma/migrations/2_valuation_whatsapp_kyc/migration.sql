-- Phase 1: gold valuation + LTV, interest options, bank pledge batches,
-- WhatsApp messaging, Aadhaar encryption columns.
--
-- Data steps that need the encryption key (moving plain Aadhaar numbers into aadhaar_enc)
-- and the WhatsApp template upgrade run in src/lib/data-migrations.ts after this migration.

-- AlterTable
ALTER TABLE "master_tax_declaration" ADD COLUMN     "advance_interest_months" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "interest_method" VARCHAR(20) NOT NULL DEFAULT 'flat',
ADD COLUMN     "penal_rate_per_month" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "customer_details" ADD COLUMN     "aadhaar_enc" TEXT,
ADD COLUMN     "aadhaar_hash" VARCHAR(64),
ADD COLUMN     "aadhaar_last4" VARCHAR(4) NOT NULL DEFAULT '',
ADD COLUMN     "whatsapp_opt_in" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "whatsapp_opt_in_at" TIMESTAMP(3),
ADD COLUMN     "whatsapp_opt_in_source" VARCHAR(20);

-- AlterTable
ALTER TABLE "organization_settings" ADD COLUMN     "at_risk_ltv_percent" DECIMAL(5,2) NOT NULL DEFAULT 90,
ADD COLUMN     "block_loans_without_rate" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "ltv_tiers" JSONB,
ADD COLUMN     "wa_access_token_enc" TEXT,
ADD COLUMN     "wa_app_secret_enc" TEXT,
ADD COLUMN     "wa_business_account_id" VARCHAR(64),
ADD COLUMN     "wa_phone_number_id" VARCHAR(64),
ADD COLUMN     "whatsapp_mode" VARCHAR(10) NOT NULL DEFAULT 'shared';

-- AlterTable
ALTER TABLE "loan_details" ADD COLUMN     "advance_interest_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "advance_interest_months" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "eligible_amount" DECIMAL(14,2),
ADD COLUMN     "interest_method" VARCHAR(20) NOT NULL DEFAULT 'flat',
ADD COLUMN     "ltv_cap_percent" DECIMAL(5,2),
ADD COLUMN     "ltv_override" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ltv_override_by" INTEGER,
ADD COLUMN     "ltv_override_reason" VARCHAR(500),
ADD COLUMN     "ltv_percent" DECIMAL(6,2),
ADD COLUMN     "market_value" DECIMAL(14,2),
ADD COLUMN     "penal_rate_per_month" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "loan_item_details" ADD COLUMN     "gross_weight" DECIMAL(10,3) NOT NULL DEFAULT 0,
ADD COLUMN     "item_value" DECIMAL(14,2),
ADD COLUMN     "rate_applied" DECIMAL(10,2),
ADD COLUMN     "stone_weight" DECIMAL(10,3) NOT NULL DEFAULT 0,
ADD COLUMN     "wastage_weight" DECIMAL(10,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "loan_part_payment" ADD COLUMN     "interest_part" DECIMAL(15,2) NOT NULL DEFAULT 0,
ADD COLUMN     "principal_part" DECIMAL(15,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "bank_deposit_details" ADD COLUMN     "batch_id" INTEGER,
ADD COLUMN     "released_amount" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "notification_templates" ADD COLUMN     "param_order" JSONB,
ADD COLUMN     "wa_category" VARCHAR(30) NOT NULL DEFAULT 'utility',
ADD COLUMN     "wa_status" VARCHAR(20) NOT NULL DEFAULT 'draft',
ADD COLUMN     "wa_template_name" VARCHAR(200);

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "delivered_on" TIMESTAMP(3),
ADD COLUMN     "error" VARCHAR(1000),
ADD COLUMN     "next_attempt_at" TIMESTAMP(3),
ADD COLUMN     "params" JSONB,
ADD COLUMN     "provider_message_id" VARCHAR(200),
ADD COLUMN     "read_on" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "metal_rates" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER,
    "purity_id" INTEGER NOT NULL,
    "rate_per_gram" DECIMAL(10,2) NOT NULL,
    "effective_date" DATE NOT NULL,
    "source" VARCHAR(20) NOT NULL DEFAULT 'manual',
    "created_by" INTEGER,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "metal_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_pledge_batches" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "bank_name" VARCHAR(200) NOT NULL,
    "bank_loan_no" VARCHAR(100) NOT NULL DEFAULT '',
    "amount" DECIMAL(14,2) NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL,
    "rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "pledge_date" DATE NOT NULL,
    "closed_date" DATE,
    "status" VARCHAR(20) NOT NULL DEFAULT 'open',
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,

    CONSTRAINT "bank_pledge_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "metal_rates_tenant_id_purity_id_effective_date_idx" ON "metal_rates"("tenant_id", "purity_id", "effective_date");

-- CreateIndex
CREATE INDEX "bank_pledge_batches_tenant_id_idx" ON "bank_pledge_batches"("tenant_id");

-- CreateIndex
CREATE INDEX "bank_pledge_batches_branch_id_status_idx" ON "bank_pledge_batches"("branch_id", "status");

-- CreateIndex
CREATE INDEX "customer_details_aadhaar_hash_idx" ON "customer_details"("aadhaar_hash");

-- CreateIndex
CREATE INDEX "bank_deposit_details_batch_id_idx" ON "bank_deposit_details"("batch_id");

-- CreateIndex
CREATE INDEX "notifications_provider_message_id_idx" ON "notifications"("provider_message_id");

-- AddForeignKey
ALTER TABLE "metal_rates" ADD CONSTRAINT "metal_rates_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "metal_rates" ADD CONSTRAINT "metal_rates_purity_id_fkey" FOREIGN KEY ("purity_id") REFERENCES "master_purity"("purity_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_pledge_batches" ADD CONSTRAINT "bank_pledge_batches_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_deposit_details" ADD CONSTRAINT "bank_deposit_details_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "bank_pledge_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Existing items only have a net weight: treat it as the gross weight (no stone, no wastage).
UPDATE "loan_item_details" SET "gross_weight" = "net_weight" WHERE "gross_weight" = 0;

-- Existing part payments: flat loans, so the whole amount counted against the total.
UPDATE "loan_part_payment" SET "principal_part" = "amount" WHERE "principal_part" = 0 AND "interest_part" = 0;

-- Settled bank deposits released their full deposit amount.
UPDATE "bank_deposit_details" SET "released_amount" = "deposit_amount" WHERE "is_bank_settled" = true;
