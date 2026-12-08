-- Renewal fee on renewed loans; vault cash movements and cash adjustments in the daily book;
-- vendors with their bills and payments.
ALTER TABLE "loan_details" ADD COLUMN "renewal_fee" DECIMAL(12,2) NOT NULL DEFAULT 0;

CREATE TABLE "vault_cash_movements" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "movement_date" DATE NOT NULL,
    "direction" VARCHAR(12) NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "description" VARCHAR(500) NOT NULL DEFAULT '',
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,
    CONSTRAINT "vault_cash_movements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "vault_cash_movements_branch_id_movement_date_idx" ON "vault_cash_movements"("branch_id", "movement_date");
CREATE INDEX "vault_cash_movements_tenant_id_idx" ON "vault_cash_movements"("tenant_id");
ALTER TABLE "vault_cash_movements" ADD CONSTRAINT "vault_cash_movements_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "cash_adjustments" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "adjustment_date" DATE NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,
    CONSTRAINT "cash_adjustments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "cash_adjustments_branch_id_adjustment_date_idx" ON "cash_adjustments"("branch_id", "adjustment_date");
CREATE INDEX "cash_adjustments_tenant_id_idx" ON "cash_adjustments"("tenant_id");
ALTER TABLE "cash_adjustments" ADD CONSTRAINT "cash_adjustments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "vendors" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "mobile_no" VARCHAR(20) NOT NULL DEFAULT '',
    "gstin" VARCHAR(15) NOT NULL DEFAULT '',
    "address" VARCHAR(500) NOT NULL DEFAULT '',
    "opening_balance" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,
    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "vendors_branch_id_idx" ON "vendors"("branch_id");
CREATE INDEX "vendors_tenant_id_idx" ON "vendors"("tenant_id");
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "vendor_transactions" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "vendor_id" INTEGER NOT NULL,
    "branch_id" INTEGER NOT NULL,
    "txn_date" DATE NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "payment_mode" VARCHAR(10) NOT NULL DEFAULT 'cash',
    "reference" VARCHAR(100) NOT NULL DEFAULT '',
    "description" VARCHAR(500) NOT NULL DEFAULT '',
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,
    CONSTRAINT "vendor_transactions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "vendor_transactions_vendor_id_txn_date_idx" ON "vendor_transactions"("vendor_id", "txn_date");
CREATE INDEX "vendor_transactions_branch_id_txn_date_idx" ON "vendor_transactions"("branch_id", "txn_date");
CREATE INDEX "vendor_transactions_tenant_id_idx" ON "vendor_transactions"("tenant_id");
ALTER TABLE "vendor_transactions" ADD CONSTRAINT "vendor_transactions_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vendor_transactions" ADD CONSTRAINT "vendor_transactions_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
