-- Phase 4: packet QR + vault, GST invoices + Tally map, state registers, more languages.
-- TD = tenant default used by every business table.

-- Names / message bodies in other languages
ALTER TABLE "master_commodity_main_category" ADD COLUMN "names" JSONB;
ALTER TABLE "master_commodity_sub_category" ADD COLUMN "names" JSONB;
ALTER TABLE "master_commodity_sub_item" ADD COLUMN "names" JSONB;
ALTER TABLE "master_purity" ADD COLUMN "names" JSONB;
ALTER TABLE "gl_accounts" ADD COLUMN "names" JSONB;
ALTER TABLE "notification_templates" ADD COLUMN "bodies" JSONB;

-- Shop settings
ALTER TABLE "organization_settings"
  ADD COLUMN "supported_languages" JSONB,
  ADD COLUMN "vault_mode" VARCHAR(10) NOT NULL DEFAULT 'simple',
  ADD COLUMN "vault_scan_to_release" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "gst_enabled" BOOLEAN NOT NULL DEFAULT false;

-- Branch: state, GST, licence, interest cap, receipt language, packet numbering
ALTER TABLE "branches"
  ADD COLUMN "state" VARCHAR(5),
  ADD COLUMN "gstin" VARCHAR(15),
  ADD COLUMN "gst_state_code" VARCHAR(2),
  ADD COLUMN "licence_no" VARCHAR(60),
  ADD COLUMN "licence_expiry" DATE,
  ADD COLUMN "interest_cap_monthly" DECIMAL(5,2),
  ADD COLUMN "receipt_language" VARCHAR(5),
  ADD COLUMN "next_packet_no" INTEGER NOT NULL DEFAULT 1;

-- Vault
CREATE TABLE "vault_packets" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "loan_id" BIGINT NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "seal_no" VARCHAR(40),
    "sealed_weight" DECIMAL(10,3),
    "locker_no" VARCHAR(60),
    "status" VARCHAR(20) NOT NULL DEFAULT 'in_vault',
    "last_scanned_at" TIMESTAMP(3),
    "released_at" TIMESTAMP(3),
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vault_packets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "vault_packets_loan_id_key" ON "vault_packets"("loan_id");
CREATE UNIQUE INDEX "vault_packets_tenant_id_code_key" ON "vault_packets"("tenant_id", "code");
CREATE INDEX "vault_packets_tenant_id_idx" ON "vault_packets"("tenant_id");
CREATE INDEX "vault_packets_branch_id_status_idx" ON "vault_packets"("branch_id", "status");
ALTER TABLE "vault_packets" ADD CONSTRAINT "vault_packets_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vault_packets" ADD CONSTRAINT "vault_packets_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loan_details"("lid") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "vault_movements" (
    "id" BIGSERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "packet_id" INTEGER NOT NULL,
    "action" VARCHAR(30) NOT NULL,
    "user_id" INTEGER,
    "locker_no" VARCHAR(60),
    "note" VARCHAR(300),
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vault_movements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "vault_movements_packet_id_at_idx" ON "vault_movements"("packet_id", "at");
CREATE INDEX "vault_movements_tenant_id_idx" ON "vault_movements"("tenant_id");
ALTER TABLE "vault_movements" ADD CONSTRAINT "vault_movements_packet_id_fkey" FOREIGN KEY ("packet_id") REFERENCES "vault_packets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "vault_checks" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'open',
    "started_by" INTEGER,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "expected" INTEGER NOT NULL DEFAULT 0,
    "found" INTEGER NOT NULL DEFAULT 0,
    "missing" JSONB,
    "extra" JSONB,
    "wrong_locker" JSONB,
    CONSTRAINT "vault_checks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "vault_checks_tenant_id_idx" ON "vault_checks"("tenant_id");
CREATE INDEX "vault_checks_branch_id_started_at_idx" ON "vault_checks"("branch_id", "started_at");
ALTER TABLE "vault_checks" ADD CONSTRAINT "vault_checks_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "vault_check_scans" (
    "id" BIGSERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "check_id" INTEGER NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "locker_no" VARCHAR(60),
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vault_check_scans_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "vault_check_scans_check_id_code_key" ON "vault_check_scans"("check_id", "code");
CREATE INDEX "vault_check_scans_tenant_id_idx" ON "vault_check_scans"("tenant_id");
ALTER TABLE "vault_check_scans" ADD CONSTRAINT "vault_check_scans_check_id_fkey" FOREIGN KEY ("check_id") REFERENCES "vault_checks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- GST
CREATE TABLE "tax_codes" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "hsn_sac" VARCHAR(10) NOT NULL,
    "rate_percent" DECIMAL(5,2) NOT NULL,
    "exempt" BOOLEAN NOT NULL DEFAULT false,
    "kind" VARCHAR(10) NOT NULL DEFAULT 'service',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "tax_codes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tax_codes_tenant_id_code_key" ON "tax_codes"("tenant_id", "code");
CREATE INDEX "tax_codes_tenant_id_idx" ON "tax_codes"("tenant_id");

CREATE TABLE "tax_invoices" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "invoice_no" VARCHAR(40) NOT NULL,
    "fy" VARCHAR(7) NOT NULL,
    "seq" INTEGER NOT NULL,
    "invoice_date" DATE NOT NULL,
    "buyer_name" VARCHAR(200) NOT NULL,
    "buyer_gstin" VARCHAR(15),
    "buyer_address" VARCHAR(300) NOT NULL DEFAULT '',
    "place_of_supply" VARCHAR(2) NOT NULL,
    "supply_type" VARCHAR(5) NOT NULL,
    "taxable" DECIMAL(14,2) NOT NULL,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "exempt_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "round_off" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'issued',
    "cancel_reason" VARCHAR(300),
    "loan_id" BIGINT,
    "auction_id" BIGINT,
    "created_by" INTEGER,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tax_invoices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tax_invoices_tenant_id_branch_id_fy_seq_key" ON "tax_invoices"("tenant_id", "branch_id", "fy", "seq");
CREATE INDEX "tax_invoices_tenant_id_idx" ON "tax_invoices"("tenant_id");
CREATE INDEX "tax_invoices_branch_id_invoice_date_idx" ON "tax_invoices"("branch_id", "invoice_date");
ALTER TABLE "tax_invoices" ADD CONSTRAINT "tax_invoices_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tax_invoices" ADD CONSTRAINT "tax_invoices_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loan_details"("lid") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "tax_invoice_lines" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "invoice_id" INTEGER NOT NULL,
    "tax_code_id" INTEGER,
    "description" VARCHAR(300) NOT NULL,
    "hsn_sac" VARCHAR(10) NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "unit" VARCHAR(10) NOT NULL DEFAULT 'NOS',
    "taxable" DECIMAL(14,2) NOT NULL,
    "rate_percent" DECIMAL(5,2) NOT NULL,
    "exempt" BOOLEAN NOT NULL DEFAULT false,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    CONSTRAINT "tax_invoice_lines_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "tax_invoice_lines_invoice_id_idx" ON "tax_invoice_lines"("invoice_id");
CREATE INDEX "tax_invoice_lines_tenant_id_idx" ON "tax_invoice_lines"("tenant_id");
ALTER TABLE "tax_invoice_lines" ADD CONSTRAINT "tax_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "tax_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tax_invoice_lines" ADD CONSTRAINT "tax_invoice_lines_tax_code_id_fkey" FOREIGN KEY ("tax_code_id") REFERENCES "tax_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tally
CREATE TABLE "tally_ledger_map" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "ledger_name" VARCHAR(200) NOT NULL,
    "parent_group" VARCHAR(100) NOT NULL,
    CONSTRAINT "tally_ledger_map_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tally_ledger_map_tenant_id_branch_id_key_key" ON "tally_ledger_map"("tenant_id", "branch_id", "key");
CREATE INDEX "tally_ledger_map_tenant_id_idx" ON "tally_ledger_map"("tenant_id");
