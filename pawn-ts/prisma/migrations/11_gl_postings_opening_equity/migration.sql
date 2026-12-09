-- Principal (and interest) repaid to the bank on re-pledge releases; opening capital and
-- earlier years' profit per branch for the balance sheet.
CREATE TABLE "bank_loan_repayments" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "repayment_date" DATE NOT NULL,
    "bank_name" VARCHAR(200) NOT NULL DEFAULT '',
    "batch_id" INTEGER,
    "deposit_id" BIGINT,
    "principal" DECIMAL(14,2) NOT NULL,
    "interest" DECIMAL(14,2) NOT NULL,
    "payment_mode" VARCHAR(10) NOT NULL,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,
    CONSTRAINT "bank_loan_repayments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "bank_loan_repayments_branch_id_repayment_date_idx" ON "bank_loan_repayments"("branch_id", "repayment_date");
CREATE INDEX "bank_loan_repayments_tenant_id_idx" ON "bank_loan_repayments"("tenant_id");
ALTER TABLE "bank_loan_repayments" ADD CONSTRAINT "bank_loan_repayments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "opening_equity" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "as_of_date" DATE NOT NULL,
    "opening_capital" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "retained_earnings" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "updated_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" INTEGER,
    CONSTRAINT "opening_equity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "opening_equity_branch_id_key" ON "opening_equity"("branch_id");
CREATE INDEX "opening_equity_tenant_id_idx" ON "opening_equity"("tenant_id");
ALTER TABLE "opening_equity" ADD CONSTRAINT "opening_equity_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
