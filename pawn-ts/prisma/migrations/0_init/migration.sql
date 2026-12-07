-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'APPRAISER', 'ACCOUNTANT', 'AUDITOR');

-- CreateTable
CREATE TABLE "master_commodity_main_category" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "name_ta" VARCHAR(50) NOT NULL DEFAULT '',
    "status" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "master_commodity_main_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "master_commodity_sub_category" (
    "sid" SERIAL NOT NULL,
    "cid" INTEGER NOT NULL,
    "sname" VARCHAR(200) NOT NULL,
    "sname_ta" VARCHAR(200) NOT NULL DEFAULT '',
    "status" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "master_commodity_sub_category_pkey" PRIMARY KEY ("sid")
);

-- CreateTable
CREATE TABLE "master_commodity_sub_item" (
    "i_id" BIGSERIAL NOT NULL,
    "cid" INTEGER NOT NULL,
    "sid" INTEGER NOT NULL,
    "iname" VARCHAR(200) NOT NULL,
    "iname_ta" VARCHAR(200) NOT NULL DEFAULT '',
    "status" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "master_commodity_sub_item_pkey" PRIMARY KEY ("i_id")
);

-- CreateTable
CREATE TABLE "master_purity" (
    "purity_id" SERIAL NOT NULL,
    "purity_name_tamil" VARCHAR(20) NOT NULL,
    "purity_name_eng" VARCHAR(20) NOT NULL,

    CONSTRAINT "master_purity_pkey" PRIMARY KEY ("purity_id")
);

-- CreateTable
CREATE TABLE "master_loan_condition" (
    "ln_condition_id" SERIAL NOT NULL,
    "condition_type_tn" VARCHAR(200),
    "condition_type_en" VARCHAR(200) NOT NULL,

    CONSTRAINT "master_loan_condition_pkey" PRIMARY KEY ("ln_condition_id")
);

-- CreateTable
CREATE TABLE "master_loan_customer_type" (
    "cus_type_id" SERIAL NOT NULL,
    "cus_type_tn" VARCHAR(200),
    "cus_type_en" VARCHAR(200),

    CONSTRAINT "master_loan_customer_type_pkey" PRIMARY KEY ("cus_type_id")
);

-- CreateTable
CREATE TABLE "master_tax_declaration" (
    "id" SERIAL NOT NULL,
    "branch_id" INTEGER NOT NULL DEFAULT 1,
    "commodity_type" INTEGER NOT NULL,
    "min_amount" BIGINT NOT NULL DEFAULT 0,
    "max_amount" BIGINT NOT NULL,
    "tax_percentage_gen_cus" DECIMAL(5,2) NOT NULL,
    "tax_percentage_other_shop" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "master_tax_declaration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_details" (
    "id" BIGSERIAL NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "father_husband_name" VARCHAR(200) NOT NULL,
    "photo_image" VARCHAR(500) NOT NULL DEFAULT '',
    "address1" VARCHAR(250) NOT NULL,
    "address2" VARCHAR(250) NOT NULL DEFAULT '',
    "mobile_no" VARCHAR(30) NOT NULL DEFAULT '',
    "whatsapp_no" VARCHAR(30) NOT NULL DEFAULT '',
    "email" VARCHAR(200) NOT NULL DEFAULT '',
    "city" VARCHAR(100) NOT NULL DEFAULT '',
    "state" VARCHAR(60) NOT NULL DEFAULT '',
    "country" VARCHAR(100) NOT NULL DEFAULT 'India',
    "pin_code" VARCHAR(10) NOT NULL DEFAULT '',
    "aadhaar_no" VARCHAR(12) NOT NULL DEFAULT '',
    "pan_no" VARCHAR(10) NOT NULL DEFAULT '',
    "occupation" VARCHAR(200) NOT NULL DEFAULT '',
    "nominee_name" VARCHAR(200) NOT NULL DEFAULT '',
    "nominee_relation" VARCHAR(100) NOT NULL DEFAULT '',
    "nominee_mobile" VARCHAR(30) NOT NULL DEFAULT '',
    "reference_name" VARCHAR(200) NOT NULL DEFAULT '',
    "reference_relation" VARCHAR(100) NOT NULL DEFAULT '',
    "reference_mobile" VARCHAR(30) NOT NULL DEFAULT '',
    "is_blacklisted" BOOLEAN NOT NULL DEFAULT false,
    "blacklist_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "blacklisted_at" TIMESTAMP(3),
    "preferred_language" VARCHAR(5) NOT NULL DEFAULT 'en',
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT,
    "updated_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,

    CONSTRAINT "customer_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_kyc_documents" (
    "id" BIGSERIAL NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "document_type" VARCHAR(50) NOT NULL,
    "file_path" VARCHAR(500) NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL DEFAULT '',
    "file_size" INTEGER NOT NULL DEFAULT 0,
    "uploaded_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploaded_by" BIGINT,

    CONSTRAINT "customer_kyc_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_activities" (
    "id" BIGSERIAL NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "metadata" JSONB,
    "performed_by" INTEGER,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "company_name" VARCHAR(100) NOT NULL DEFAULT '',
    "proprietor" VARCHAR(100) NOT NULL DEFAULT '',
    "logo_url" TEXT,
    "receipt_language" VARCHAR(5) NOT NULL DEFAULT 'ta',
    "dashboard_refresh_seconds" INTEGER NOT NULL DEFAULT 60,
    "module_bank_loans_enabled" BOOLEAN NOT NULL DEFAULT false,
    "module_auctions_enabled" BOOLEAN NOT NULL DEFAULT false,
    "module_investments_enabled" BOOLEAN NOT NULL DEFAULT false,
    "module_gl_enabled" BOOLEAN NOT NULL DEFAULT false,
    "module_notifications_enabled" BOOLEAN NOT NULL DEFAULT false,
    "qr_codes_enabled" BOOLEAN NOT NULL DEFAULT false,
    "session_timeout_minutes" INTEGER NOT NULL DEFAULT 30,
    "cash_limit" DECIMAL(15,2) NOT NULL DEFAULT 500000,
    "updated_on" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organization_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branches" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "address" VARCHAR(250) NOT NULL DEFAULT '',
    "proprietor" VARCHAR(100) NOT NULL DEFAULT '',
    "landline" VARCHAR(30) NOT NULL DEFAULT '',
    "phone" VARCHAR(20) NOT NULL DEFAULT '',
    "whatsapp_no" VARCHAR(20) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "password_hash" VARCHAR(200) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "role" "UserRole" NOT NULL,
    "branch_id" INTEGER,
    "preferred_language" VARCHAR(5) NOT NULL DEFAULT 'en',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "action" VARCHAR(100) NOT NULL,
    "entity" VARCHAR(100) NOT NULL,
    "entity_id" VARCHAR(100),
    "details" JSONB,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" SERIAL NOT NULL,
    "employee_code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "mobile" VARCHAR(30) NOT NULL DEFAULT '',
    "email" VARCHAR(200) NOT NULL DEFAULT '',
    "designation" VARCHAR(100) NOT NULL DEFAULT '',
    "branch_id" INTEGER,
    "user_id" INTEGER,
    "joining_date" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_on" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_details" (
    "lid" BIGSERIAL NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "invoice_no" BIGINT NOT NULL,
    "bill_no" BIGINT NOT NULL DEFAULT 0,
    "loan_date" DATE NOT NULL,
    "loan_condition" INTEGER NOT NULL,
    "loan_condition_deadline_month" INTEGER NOT NULL DEFAULT 0,
    "condition_time_type" INTEGER NOT NULL DEFAULT 0,
    "loan_customer_type" INTEGER NOT NULL,
    "commodity_type" INTEGER NOT NULL,
    "net_weight_gold" DECIMAL(10,3) NOT NULL DEFAULT 0,
    "net_weight_silver" DECIMAL(10,3) NOT NULL DEFAULT 0,
    "loan_amount" DECIMAL(12,2) NOT NULL,
    "loan_amount_words" VARCHAR(150) NOT NULL DEFAULT '',
    "interest" DECIMAL(5,2) NOT NULL,
    "dead_line_month" INTEGER NOT NULL DEFAULT 12,
    "summary" TEXT NOT NULL DEFAULT '',
    "renewal_date" DATE NOT NULL,
    "is_settled" INTEGER NOT NULL DEFAULT 0,
    "is_bill_settled" INTEGER NOT NULL DEFAULT 0,
    "old_loan_id" VARCHAR(250) NOT NULL DEFAULT '',
    "settled_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "loan_settled_date" DATE,
    "default_status" BOOLEAN NOT NULL DEFAULT false,
    "qr_code" VARCHAR(500),
    "branch_id" INTEGER NOT NULL DEFAULT 1,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT,
    "updated_by" BIGINT,

    CONSTRAINT "loan_details_pkey" PRIMARY KEY ("lid")
);

-- CreateTable
CREATE TABLE "loan_item_details" (
    "id" BIGSERIAL NOT NULL,
    "lid" BIGINT NOT NULL,
    "item_id" BIGINT NOT NULL,
    "commodity_sub_type" INTEGER NOT NULL,
    "purity_id" INTEGER NOT NULL,
    "no_of_items" INTEGER NOT NULL,
    "net_weight" DECIMAL(10,3) NOT NULL,

    CONSTRAINT "loan_item_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_part_payment" (
    "p_id" BIGSERIAL NOT NULL,
    "lid" BIGINT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "pay_date" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT,

    CONSTRAINT "loan_part_payment_pkey" PRIMARY KEY ("p_id")
);

-- CreateTable
CREATE TABLE "bank_deposit_details" (
    "bid" BIGSERIAL NOT NULL,
    "customer_id" BIGINT,
    "bill_id" BIGINT NOT NULL,
    "bank_name" VARCHAR(200) NOT NULL,
    "receipt_no" VARCHAR(200) NOT NULL DEFAULT '',
    "deposit_amount" DECIMAL(12,2) NOT NULL,
    "deposit_date" DATE,
    "closing_date" DATE,
    "is_bank_settled" BOOLEAN NOT NULL DEFAULT false,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT,

    CONSTRAINT "bank_deposit_details_pkey" PRIMARY KEY ("bid")
);

-- CreateTable
CREATE TABLE "loan_top_up_details" (
    "t_id" BIGSERIAL NOT NULL,
    "lid" BIGINT NOT NULL,
    "topup_amt" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "close_amt" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "interest_amt" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "interest_dis_amt" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "tot_month" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "tot_pay_amt" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_top_up_details_pkey" PRIMARY KEY ("t_id")
);

-- CreateTable
CREATE TABLE "auction_notices" (
    "id" BIGSERIAL NOT NULL,
    "lid" BIGINT NOT NULL,
    "notice_date" DATE NOT NULL,
    "auction_date" DATE,
    "redemption_date" DATE,
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "sale_amount" DECIMAL(15,2),
    "buyer_name" VARCHAR(200),
    "auction_charges" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "penalty_amount" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "interest_owed" DECIMAL(15,2),
    "principal_outstanding" DECIMAL(15,2),
    "surplus_refund" DECIMAL(15,2),
    "deficit_amount" DECIMAL(15,2),
    "refund_status" VARCHAR(30),
    "refund_paid_on" TIMESTAMP(3),
    "legal_notice_sent" BOOLEAN NOT NULL DEFAULT false,
    "advertisement_sent" BOOLEAN NOT NULL DEFAULT false,
    "completed_on" TIMESTAMP(3),
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auction_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "income_expenses_master" (
    "in_id" SERIAL NOT NULL,
    "user_name" VARCHAR(200) NOT NULL,
    "exp_description" VARCHAR(250) NOT NULL,
    "exp_category" INTEGER NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "entry_date" DATE NOT NULL,
    "branch_id" INTEGER NOT NULL DEFAULT 1,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT,

    CONSTRAINT "income_expenses_master_pkey" PRIMARY KEY ("in_id")
);

-- CreateTable
CREATE TABLE "daily_cash_balances" (
    "id" SERIAL NOT NULL,
    "branch_id" INTEGER NOT NULL,
    "balance_date" DATE NOT NULL,
    "opening_balance" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "closing_balance" DECIMAL(15,2),
    "physical_count" DECIMAL(15,2),
    "closing_variance" DECIMAL(15,2),
    "recommended_bank_deposit" DECIMAL(15,2),
    "is_closed" BOOLEAN NOT NULL DEFAULT false,
    "closed_on" TIMESTAMP(3),
    "closed_by" INTEGER,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',

    CONSTRAINT "daily_cash_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_denomination_counts" (
    "id" SERIAL NOT NULL,
    "balance_id" INTEGER NOT NULL,
    "denomination" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "cash_denomination_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_shop_deposits" (
    "id" SERIAL NOT NULL,
    "branch_id" INTEGER NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "bank_name" VARCHAR(100) NOT NULL,
    "reference" VARCHAR(100) NOT NULL DEFAULT '',
    "deposit_date" DATE NOT NULL,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,

    CONSTRAINT "cash_shop_deposits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_transfers" (
    "id" SERIAL NOT NULL,
    "from_branch_id" INTEGER NOT NULL,
    "to_branch_id" INTEGER NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "transfer_date" DATE NOT NULL,
    "description" VARCHAR(500) NOT NULL DEFAULT '',
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,

    CONSTRAINT "cash_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_entries" (
    "id" SERIAL NOT NULL,
    "branch_id" INTEGER NOT NULL,
    "entry_type" VARCHAR(30) NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "entry_date" DATE NOT NULL,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,

    CONSTRAINT "petty_cash_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_meta" (
    "loan_item_id" BIGINT NOT NULL,
    "location" VARCHAR(100),
    "locker_no" VARCHAR(50),
    "photo_url" VARCHAR(500),
    "item_status" VARCHAR(30),
    "notes" VARCHAR(500) NOT NULL DEFAULT '',

    CONSTRAINT "inventory_meta_pkey" PRIMARY KEY ("loan_item_id")
);

-- CreateTable
CREATE TABLE "gl_accounts" (
    "id" SERIAL NOT NULL,
    "branch_id" INTEGER NOT NULL DEFAULT 1,
    "code" VARCHAR(20) NOT NULL,
    "name_en" VARCHAR(200) NOT NULL,
    "name_ta" VARCHAR(200) NOT NULL,
    "account_type" VARCHAR(30) NOT NULL,

    CONSTRAINT "gl_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" INTEGER NOT NULL,
    "entry_date" DATE NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "reference_type" VARCHAR(50),
    "reference_id" VARCHAR(100),
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" BIGSERIAL NOT NULL,
    "journal_entry_id" BIGINT NOT NULL,
    "account_id" INTEGER NOT NULL,
    "debit" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(15,2) NOT NULL DEFAULT 0,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investments" (
    "id" SERIAL NOT NULL,
    "branch_id" INTEGER NOT NULL DEFAULT 1,
    "investor_type" VARCHAR(30) NOT NULL,
    "investor_name" VARCHAR(200) NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "investment_date" DATE NOT NULL,
    "purpose" VARCHAR(500) NOT NULL DEFAULT '',
    "profit_share_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(30) NOT NULL DEFAULT 'active',
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,

    CONSTRAINT "investments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_transactions" (
    "id" SERIAL NOT NULL,
    "investment_id" INTEGER NOT NULL,
    "txn_type" VARCHAR(30) NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "txn_date" DATE NOT NULL,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investment_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_advances" (
    "id" SERIAL NOT NULL,
    "branch_id" INTEGER NOT NULL,
    "advance_type" VARCHAR(30) NOT NULL,
    "party_name" VARCHAR(200) NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "balance" DECIMAL(15,2) NOT NULL,
    "advance_date" DATE NOT NULL,
    "due_date" DATE,
    "purpose" VARCHAR(500) NOT NULL DEFAULT '',
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,

    CONSTRAINT "pay_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_advance_recoveries" (
    "id" SERIAL NOT NULL,
    "pay_advance_id" INTEGER NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "recovery_date" DATE NOT NULL,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_advance_recoveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_templates" (
    "id" SERIAL NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "channel" VARCHAR(20) NOT NULL,
    "subject_en" VARCHAR(500),
    "subject_ta" VARCHAR(500),
    "body_en" TEXT NOT NULL,
    "body_ta" TEXT NOT NULL,

    CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" INTEGER,
    "customer_id" BIGINT,
    "loan_id" BIGINT,
    "channel" VARCHAR(20) NOT NULL,
    "language" VARCHAR(5) NOT NULL DEFAULT 'en',
    "recipient" VARCHAR(200) NOT NULL,
    "subject" VARCHAR(500),
    "body" TEXT NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "template_key" VARCHAR(100),
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_on" TIMESTAMP(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "master_commodity_sub_category_cid_sname_key" ON "master_commodity_sub_category"("cid", "sname");

-- CreateIndex
CREATE UNIQUE INDEX "master_commodity_sub_item_cid_sid_iname_key" ON "master_commodity_sub_item"("cid", "sid", "iname");

-- CreateIndex
CREATE INDEX "idx_tax_slab_lookup" ON "master_tax_declaration"("branch_id", "commodity_type", "min_amount", "max_amount");

-- CreateIndex
CREATE UNIQUE INDEX "customer_details_customer_id_key" ON "customer_details"("customer_id");

-- CreateIndex
CREATE INDEX "idx_customer_name" ON "customer_details"("name");

-- CreateIndex
CREATE INDEX "customer_details_mobile_no_idx" ON "customer_details"("mobile_no");

-- CreateIndex
CREATE INDEX "customer_details_is_blacklisted_idx" ON "customer_details"("is_blacklisted");

-- CreateIndex
CREATE INDEX "customer_kyc_documents_customer_id_idx" ON "customer_kyc_documents"("customer_id");

-- CreateIndex
CREATE INDEX "customer_activities_customer_id_created_on_idx" ON "customer_activities"("customer_id", "created_on");

-- CreateIndex
CREATE UNIQUE INDEX "branches_code_key" ON "branches"("code");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "audit_logs_user_id_created_on_idx" ON "audit_logs"("user_id", "created_on");

-- CreateIndex
CREATE INDEX "audit_logs_created_on_idx" ON "audit_logs"("created_on");

-- CreateIndex
CREATE UNIQUE INDEX "employees_employee_code_key" ON "employees"("employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_user_id_key" ON "employees"("user_id");

-- CreateIndex
CREATE INDEX "employees_branch_id_idx" ON "employees"("branch_id");

-- CreateIndex
CREATE INDEX "loan_details_customer_id_idx" ON "loan_details"("customer_id");

-- CreateIndex
CREATE INDEX "loan_details_is_settled_renewal_date_idx" ON "loan_details"("is_settled", "renewal_date");

-- CreateIndex
CREATE INDEX "loan_details_loan_date_idx" ON "loan_details"("loan_date");

-- CreateIndex
CREATE INDEX "loan_details_branch_id_idx" ON "loan_details"("branch_id");

-- CreateIndex
CREATE INDEX "loan_details_qr_code_idx" ON "loan_details"("qr_code");

-- CreateIndex
CREATE UNIQUE INDEX "loan_details_branch_id_invoice_no_key" ON "loan_details"("branch_id", "invoice_no");

-- CreateIndex
CREATE INDEX "loan_item_details_lid_idx" ON "loan_item_details"("lid");

-- CreateIndex
CREATE INDEX "loan_part_payment_lid_idx" ON "loan_part_payment"("lid");

-- CreateIndex
CREATE INDEX "bank_deposit_details_bill_id_is_bank_settled_idx" ON "bank_deposit_details"("bill_id", "is_bank_settled");

-- CreateIndex
CREATE INDEX "loan_top_up_details_lid_idx" ON "loan_top_up_details"("lid");

-- CreateIndex
CREATE UNIQUE INDEX "auction_notices_lid_key" ON "auction_notices"("lid");

-- CreateIndex
CREATE INDEX "income_expenses_master_entry_date_idx" ON "income_expenses_master"("entry_date");

-- CreateIndex
CREATE UNIQUE INDEX "daily_cash_balances_branch_id_balance_date_key" ON "daily_cash_balances"("branch_id", "balance_date");

-- CreateIndex
CREATE UNIQUE INDEX "cash_denomination_counts_balance_id_denomination_key" ON "cash_denomination_counts"("balance_id", "denomination");

-- CreateIndex
CREATE INDEX "cash_shop_deposits_branch_id_deposit_date_idx" ON "cash_shop_deposits"("branch_id", "deposit_date");

-- CreateIndex
CREATE INDEX "cash_transfers_transfer_date_idx" ON "cash_transfers"("transfer_date");

-- CreateIndex
CREATE INDEX "petty_cash_entries_branch_id_entry_date_idx" ON "petty_cash_entries"("branch_id", "entry_date");

-- CreateIndex
CREATE UNIQUE INDEX "gl_accounts_branch_id_code_key" ON "gl_accounts"("branch_id", "code");

-- CreateIndex
CREATE INDEX "journal_entries_branch_id_entry_date_idx" ON "journal_entries"("branch_id", "entry_date");

-- CreateIndex
CREATE INDEX "journal_lines_journal_entry_id_idx" ON "journal_lines"("journal_entry_id");

-- CreateIndex
CREATE INDEX "investments_branch_id_status_idx" ON "investments"("branch_id", "status");

-- CreateIndex
CREATE INDEX "investment_transactions_investment_id_idx" ON "investment_transactions"("investment_id");

-- CreateIndex
CREATE INDEX "pay_advances_branch_id_status_idx" ON "pay_advances"("branch_id", "status");

-- CreateIndex
CREATE INDEX "pay_advance_recoveries_pay_advance_id_idx" ON "pay_advance_recoveries"("pay_advance_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_templates_key_key" ON "notification_templates"("key");

-- CreateIndex
CREATE INDEX "notifications_status_created_on_idx" ON "notifications"("status", "created_on");

-- AddForeignKey
ALTER TABLE "master_commodity_sub_category" ADD CONSTRAINT "master_commodity_sub_category_cid_fkey" FOREIGN KEY ("cid") REFERENCES "master_commodity_main_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_commodity_sub_item" ADD CONSTRAINT "master_commodity_sub_item_cid_fkey" FOREIGN KEY ("cid") REFERENCES "master_commodity_main_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_commodity_sub_item" ADD CONSTRAINT "master_commodity_sub_item_sid_fkey" FOREIGN KEY ("sid") REFERENCES "master_commodity_sub_category"("sid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_tax_declaration" ADD CONSTRAINT "master_tax_declaration_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_tax_declaration" ADD CONSTRAINT "master_tax_declaration_commodity_type_fkey" FOREIGN KEY ("commodity_type") REFERENCES "master_commodity_main_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_kyc_documents" ADD CONSTRAINT "customer_kyc_documents_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_details"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_activities" ADD CONSTRAINT "customer_activities_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_details"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_details" ADD CONSTRAINT "loan_details_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_details" ADD CONSTRAINT "loan_details_commodity_type_fkey" FOREIGN KEY ("commodity_type") REFERENCES "master_commodity_main_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_details" ADD CONSTRAINT "loan_details_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_item_details" ADD CONSTRAINT "loan_item_details_lid_fkey" FOREIGN KEY ("lid") REFERENCES "loan_details"("lid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_item_details" ADD CONSTRAINT "loan_item_details_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "master_commodity_sub_item"("i_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_item_details" ADD CONSTRAINT "loan_item_details_commodity_sub_type_fkey" FOREIGN KEY ("commodity_sub_type") REFERENCES "master_commodity_sub_category"("sid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_item_details" ADD CONSTRAINT "loan_item_details_purity_id_fkey" FOREIGN KEY ("purity_id") REFERENCES "master_purity"("purity_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_part_payment" ADD CONSTRAINT "loan_part_payment_lid_fkey" FOREIGN KEY ("lid") REFERENCES "loan_details"("lid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_deposit_details" ADD CONSTRAINT "bank_deposit_details_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_details"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_deposit_details" ADD CONSTRAINT "bank_deposit_details_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "loan_details"("lid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_top_up_details" ADD CONSTRAINT "loan_top_up_details_lid_fkey" FOREIGN KEY ("lid") REFERENCES "loan_details"("lid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_notices" ADD CONSTRAINT "auction_notices_lid_fkey" FOREIGN KEY ("lid") REFERENCES "loan_details"("lid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_expenses_master" ADD CONSTRAINT "income_expenses_master_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_cash_balances" ADD CONSTRAINT "daily_cash_balances_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_denomination_counts" ADD CONSTRAINT "cash_denomination_counts_balance_id_fkey" FOREIGN KEY ("balance_id") REFERENCES "daily_cash_balances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_shop_deposits" ADD CONSTRAINT "cash_shop_deposits_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_from_branch_id_fkey" FOREIGN KEY ("from_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_to_branch_id_fkey" FOREIGN KEY ("to_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_meta" ADD CONSTRAINT "inventory_meta_loan_item_id_fkey" FOREIGN KEY ("loan_item_id") REFERENCES "loan_item_details"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gl_accounts" ADD CONSTRAINT "gl_accounts_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "gl_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investments" ADD CONSTRAINT "investments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_advances" ADD CONSTRAINT "pay_advances_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_advance_recoveries" ADD CONSTRAINT "pay_advance_recoveries_pay_advance_id_fkey" FOREIGN KEY ("pay_advance_id") REFERENCES "pay_advances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

