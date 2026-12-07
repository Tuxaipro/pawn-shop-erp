-- Multi-tenancy: every business table gets tenant_id.
--
-- All rows that exist before this migration belong to the first shop (tenant 1).
-- The column default reads the app.tenant_id session setting; the application always
-- sets tenant_id itself, so the default only matters here (backfill) and as a
-- fail-safe: an insert that forgets tenant_id gets NULL and is rejected.
-- Shared reference tables (purity, loan condition, customer type) have no tenant_id.
SELECT set_config('app.tenant_id', '1', false);

-- DropIndex
DROP INDEX "master_commodity_sub_category_cid_sname_key";

-- DropIndex
DROP INDEX "master_commodity_sub_item_cid_sid_iname_key";

-- DropIndex
DROP INDEX "customer_details_customer_id_key";

-- DropIndex
DROP INDEX "branches_code_key";

-- DropIndex
DROP INDEX "employees_employee_code_key";

-- DropIndex
DROP INDEX "notification_templates_key_key";

-- AlterTable
ALTER TABLE "master_commodity_main_category" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "master_commodity_sub_category" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "master_commodity_sub_item" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "master_tax_declaration" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "customer_details" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "customer_kyc_documents" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "customer_activities" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
CREATE SEQUENCE organization_settings_id_seq AS integer;
ALTER TABLE "organization_settings" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
ALTER COLUMN "id" SET DEFAULT nextval('organization_settings_id_seq');
ALTER SEQUENCE organization_settings_id_seq OWNED BY "organization_settings"."id";

-- AlterTable
ALTER TABLE "branches" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "loan_details" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "loan_item_details" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "loan_part_payment" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "bank_deposit_details" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "loan_top_up_details" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "auction_notices" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "income_expenses_master" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "daily_cash_balances" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "cash_denomination_counts" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "cash_shop_deposits" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "cash_transfers" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "petty_cash_entries" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "inventory_meta" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "gl_accounts" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "journal_entries" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "journal_lines" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "investments" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "investment_transactions" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "pay_advances" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "pay_advance_recoveries" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "notification_templates" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer;

-- CreateTable
CREATE TABLE "tenants" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "slug" VARCHAR(60) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenants_slug_key" ON "tenants"("slug");

-- First shop, owner of all existing data
INSERT INTO "tenants" ("id", "name", "slug", "status")
VALUES (1, 'Default shop', 'default', 'active')
ON CONFLICT ("id") DO NOTHING;
SELECT setval(pg_get_serial_sequence('tenants', 'id'), GREATEST((SELECT MAX("id") FROM "tenants"), 1));
SELECT setval('organization_settings_id_seq', GREATEST((SELECT MAX("id") FROM "organization_settings"), 1));

-- CreateIndex
CREATE INDEX "master_commodity_main_category_tenant_id_idx" ON "master_commodity_main_category"("tenant_id");

-- CreateIndex
CREATE INDEX "master_commodity_sub_category_tenant_id_idx" ON "master_commodity_sub_category"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "master_commodity_sub_category_tenant_id_cid_sname_key" ON "master_commodity_sub_category"("tenant_id", "cid", "sname");

-- CreateIndex
CREATE INDEX "master_commodity_sub_item_tenant_id_idx" ON "master_commodity_sub_item"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "master_commodity_sub_item_tenant_id_cid_sid_iname_key" ON "master_commodity_sub_item"("tenant_id", "cid", "sid", "iname");

-- CreateIndex
CREATE INDEX "master_tax_declaration_tenant_id_idx" ON "master_tax_declaration"("tenant_id");

-- CreateIndex
CREATE INDEX "customer_details_tenant_id_idx" ON "customer_details"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_details_tenant_id_customer_id_key" ON "customer_details"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "customer_kyc_documents_tenant_id_idx" ON "customer_kyc_documents"("tenant_id");

-- CreateIndex
CREATE INDEX "customer_activities_tenant_id_idx" ON "customer_activities"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "organization_settings_tenant_id_key" ON "organization_settings"("tenant_id");

-- CreateIndex
CREATE INDEX "branches_tenant_id_idx" ON "branches"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "branches_tenant_id_code_key" ON "branches"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "users_tenant_id_idx" ON "users"("tenant_id");

-- CreateIndex
CREATE INDEX "audit_logs_tenant_id_idx" ON "audit_logs"("tenant_id");

-- CreateIndex
CREATE INDEX "employees_tenant_id_idx" ON "employees"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_tenant_id_employee_code_key" ON "employees"("tenant_id", "employee_code");

-- CreateIndex
CREATE INDEX "loan_details_tenant_id_idx" ON "loan_details"("tenant_id");

-- CreateIndex
CREATE INDEX "loan_item_details_tenant_id_idx" ON "loan_item_details"("tenant_id");

-- CreateIndex
CREATE INDEX "loan_part_payment_tenant_id_idx" ON "loan_part_payment"("tenant_id");

-- CreateIndex
CREATE INDEX "bank_deposit_details_tenant_id_idx" ON "bank_deposit_details"("tenant_id");

-- CreateIndex
CREATE INDEX "loan_top_up_details_tenant_id_idx" ON "loan_top_up_details"("tenant_id");

-- CreateIndex
CREATE INDEX "auction_notices_tenant_id_idx" ON "auction_notices"("tenant_id");

-- CreateIndex
CREATE INDEX "income_expenses_master_tenant_id_idx" ON "income_expenses_master"("tenant_id");

-- CreateIndex
CREATE INDEX "daily_cash_balances_tenant_id_idx" ON "daily_cash_balances"("tenant_id");

-- CreateIndex
CREATE INDEX "cash_denomination_counts_tenant_id_idx" ON "cash_denomination_counts"("tenant_id");

-- CreateIndex
CREATE INDEX "cash_shop_deposits_tenant_id_idx" ON "cash_shop_deposits"("tenant_id");

-- CreateIndex
CREATE INDEX "cash_transfers_tenant_id_idx" ON "cash_transfers"("tenant_id");

-- CreateIndex
CREATE INDEX "petty_cash_entries_tenant_id_idx" ON "petty_cash_entries"("tenant_id");

-- CreateIndex
CREATE INDEX "inventory_meta_tenant_id_idx" ON "inventory_meta"("tenant_id");

-- CreateIndex
CREATE INDEX "gl_accounts_tenant_id_idx" ON "gl_accounts"("tenant_id");

-- CreateIndex
CREATE INDEX "journal_entries_tenant_id_idx" ON "journal_entries"("tenant_id");

-- CreateIndex
CREATE INDEX "journal_lines_tenant_id_idx" ON "journal_lines"("tenant_id");

-- CreateIndex
CREATE INDEX "investments_tenant_id_idx" ON "investments"("tenant_id");

-- CreateIndex
CREATE INDEX "investment_transactions_tenant_id_idx" ON "investment_transactions"("tenant_id");

-- CreateIndex
CREATE INDEX "pay_advances_tenant_id_idx" ON "pay_advances"("tenant_id");

-- CreateIndex
CREATE INDEX "pay_advance_recoveries_tenant_id_idx" ON "pay_advance_recoveries"("tenant_id");

-- CreateIndex
CREATE INDEX "notification_templates_tenant_id_idx" ON "notification_templates"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_templates_tenant_id_key_key" ON "notification_templates"("tenant_id", "key");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_idx" ON "notifications"("tenant_id");


SELECT set_config('app.tenant_id', '', false);
