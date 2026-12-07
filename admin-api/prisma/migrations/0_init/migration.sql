-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "admin_users" (
    "id" SERIAL NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "password_hash" VARCHAR(100) NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    "totp_secret" TEXT,
    "totp_enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_active_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit" (
    "id" SERIAL NOT NULL,
    "admin_id" INTEGER,
    "action" VARCHAR(60) NOT NULL,
    "entity" VARCHAR(40) NOT NULL,
    "entity_id" VARCHAR(60),
    "details" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" VARCHAR(60) NOT NULL,
    "base_price" INTEGER NOT NULL,
    "included_branches" INTEGER NOT NULL DEFAULT 1,
    "extra_branch_price" INTEGER NOT NULL DEFAULT 0,
    "max_branches" INTEGER,
    "max_staff" INTEGER,
    "yearly_months" INTEGER NOT NULL DEFAULT 10,
    "yearly_price" INTEGER,
    "trial_days" INTEGER NOT NULL DEFAULT 0,
    "setup_fee" INTEGER NOT NULL DEFAULT 0,
    "features" JSONB NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" SERIAL NOT NULL,
    "slug" VARCHAR(60) NOT NULL,
    "shop_name" VARCHAR(200) NOT NULL,
    "owner_name" VARCHAR(200) NOT NULL,
    "mobile" VARCHAR(15) NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "state" VARCHAR(40) NOT NULL,
    "language" VARCHAR(5) NOT NULL DEFAULT 'en',
    "gstin" VARCHAR(15),
    "deployment" VARCHAR(10) NOT NULL DEFAULT 'saas',
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending_payment',
    "erp_tenant_id" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "password_hash" VARCHAR(100),
    "signup_token" VARCHAR(60),
    "resume_sent_at" TIMESTAMP(3),
    "resume_count" INTEGER NOT NULL DEFAULT 0,
    "plan_id" INTEGER,
    "cycle" VARCHAR(10) NOT NULL DEFAULT 'monthly',
    "branches" INTEGER NOT NULL DEFAULT 1,
    "addons" JSONB,
    "credit_balance" INTEGER NOT NULL DEFAULT 0,
    "period_start" DATE,
    "next_charge_on" DATE,
    "pending_adjustment" INTEGER NOT NULL DEFAULT 0,
    "grace_until" DATE,
    "gateway" VARCHAR(20),
    "gateway_customer_id" VARCHAR(80),
    "mandate_id" VARCHAR(80),
    "mandate_status" VARCHAR(12) NOT NULL DEFAULT 'none',
    "mandate_max" INTEGER,
    "mandate_expiry" DATE,
    "migration_source" VARCHAR(30),
    "lead_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activated_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" SERIAL NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "client_id" INTEGER NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "description" VARCHAR(300) NOT NULL,
    "lines" JSONB NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'scheduled',
    "due_on" DATE NOT NULL,
    "period_start" DATE,
    "period_end" DATE,
    "notice_sent_at" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_retry_on" DATE,
    "failure_reason" VARCHAR(300),
    "method" VARCHAR(10),
    "gateway" VARCHAR(20),
    "gateway_ref" VARCHAR(100),
    "pay_link_url" VARCHAR(500),
    "paid_at" TIMESTAMP(3),
    "recorded_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gateway_events" (
    "id" SERIAL NOT NULL,
    "gateway" VARCHAR(20) NOT NULL,
    "event_id" VARCHAR(120) NOT NULL,
    "type" VARCHAR(80) NOT NULL,
    "payload" JSONB NOT NULL,
    "handled" BOOLEAN NOT NULL DEFAULT false,
    "error" VARCHAR(500),
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gateway_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gateway_configs" (
    "gateway" VARCHAR(20) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "environment" VARCHAR(5) NOT NULL DEFAULT 'test',
    "key_id" VARCHAR(120),
    "key_secret_enc" TEXT,
    "webhook_secret_enc" TEXT,
    "last_webhook_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gateway_configs_pkey" PRIMARY KEY ("gateway")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "shop_name" VARCHAR(200) NOT NULL,
    "mobile" VARCHAR(15) NOT NULL,
    "email" VARCHAR(200),
    "state" VARCHAR(40),
    "branches" INTEGER NOT NULL DEFAULT 1,
    "source" VARCHAR(20) NOT NULL DEFAULT 'website',
    "stage" VARCHAR(20) NOT NULL DEFAULT 'new',
    "owner_id" INTEGER,
    "best_time" VARCHAR(40),
    "next_action" VARCHAR(200),
    "next_action_on" DATE,
    "demo_at" TIMESTAMP(3),
    "expected_plan" VARCHAR(30),
    "lost_reason" VARCHAR(200),
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stage_changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_activities" (
    "id" SERIAL NOT NULL,
    "lead_id" INTEGER NOT NULL,
    "admin_id" INTEGER,
    "kind" VARCHAR(20) NOT NULL,
    "text" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "migrations" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "source" VARCHAR(30) NOT NULL,
    "fee" INTEGER NOT NULL,
    "fee_paid" BOOLEAN NOT NULL DEFAULT false,
    "stage" VARCHAR(20) NOT NULL DEFAULT 'waiting_data',
    "owner_id" INTEGER,
    "due_on" DATE,
    "reconciliation" VARCHAR(500),
    "trial_runs" INTEGER NOT NULL DEFAULT 0,
    "signed_off_at" TIMESTAMP(3),
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "migrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_snapshots" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "taken_on" DATE NOT NULL,
    "branches" INTEGER NOT NULL,
    "staff" INTEGER NOT NULL,
    "open_loans" INTEGER NOT NULL,
    "customers" INTEGER NOT NULL,
    "whatsapp" INTEGER NOT NULL,
    "upi" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "usage_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_codes" (
    "id" SERIAL NOT NULL,
    "mobile" VARCHAR(15) NOT NULL,
    "purpose" VARCHAR(10) NOT NULL,
    "code_hash" VARCHAR(64) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counters" (
    "key" VARCHAR(40) NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "counters_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE INDEX "admin_audit_created_at_idx" ON "admin_audit"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_version_key" ON "plans"("code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "clients_slug_key" ON "clients"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "clients_mobile_key" ON "clients"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "clients_signup_token_key" ON "clients"("signup_token");

-- CreateIndex
CREATE UNIQUE INDEX "clients_lead_id_key" ON "clients"("lead_id");

-- CreateIndex
CREATE INDEX "clients_status_idx" ON "clients"("status");

-- CreateIndex
CREATE INDEX "clients_next_charge_on_idx" ON "clients"("next_charge_on");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_number_key" ON "receipts"("number");

-- CreateIndex
CREATE INDEX "receipts_client_id_due_on_idx" ON "receipts"("client_id", "due_on");

-- CreateIndex
CREATE INDEX "receipts_status_due_on_idx" ON "receipts"("status", "due_on");

-- CreateIndex
CREATE UNIQUE INDEX "gateway_events_gateway_event_id_key" ON "gateway_events"("gateway", "event_id");

-- CreateIndex
CREATE INDEX "leads_stage_idx" ON "leads"("stage");

-- CreateIndex
CREATE INDEX "leads_mobile_idx" ON "leads"("mobile");

-- CreateIndex
CREATE INDEX "lead_activities_lead_id_idx" ON "lead_activities"("lead_id");

-- CreateIndex
CREATE INDEX "migrations_stage_idx" ON "migrations"("stage");

-- CreateIndex
CREATE UNIQUE INDEX "usage_snapshots_client_id_taken_on_key" ON "usage_snapshots"("client_id", "taken_on");

-- CreateIndex
CREATE INDEX "otp_codes_mobile_created_at_idx" ON "otp_codes"("mobile", "created_at");

-- AddForeignKey
ALTER TABLE "admin_audit" ADD CONSTRAINT "admin_audit_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activities" ADD CONSTRAINT "lead_activities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migrations" ADD CONSTRAINT "migrations_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_snapshots" ADD CONSTRAINT "usage_snapshots_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

