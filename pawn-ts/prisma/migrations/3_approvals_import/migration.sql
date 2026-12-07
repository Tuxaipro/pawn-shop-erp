-- AlterTable
ALTER TABLE "customer_details" ADD COLUMN     "legacy_ref" VARCHAR(60);

-- CreateTable
CREATE TABLE "approval_rules" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "type" VARCHAR(40) NOT NULL,
    "threshold_amount" DECIMAL(14,2),
    "approver_roles" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER,
    "types" JSONB NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "entity" VARCHAR(40) NOT NULL,
    "entity_id" VARCHAR(40),
    "summary" VARCHAR(500) NOT NULL,
    "amount" DECIMAL(14,2),
    "payload" JSONB NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "requested_by" INTEGER NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" INTEGER,
    "decided_at" TIMESTAMP(3),
    "comment" VARCHAR(500),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "result" JSONB,
    "error" VARCHAR(1000),

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batches" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "branch_id" INTEGER NOT NULL,
    "source" VARCHAR(20) NOT NULL DEFAULT 'csv',
    "entity" VARCHAR(30) NOT NULL,
    "file_name" VARCHAR(255) NOT NULL DEFAULT '',
    "status" VARCHAR(20) NOT NULL DEFAULT 'staged',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "valid_rows" INTEGER NOT NULL DEFAULT 0,
    "error_rows" INTEGER NOT NULL DEFAULT 0,
    "loaded_rows" INTEGER NOT NULL DEFAULT 0,
    "summary" JSONB,
    "started_by" INTEGER NOT NULL,
    "created_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "loaded_on" TIMESTAMP(3),
    "rolled_back_on" TIMESTAMP(3),

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_rows" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL DEFAULT (NULLIF(current_setting('app.tenant_id', true), ''))::integer,
    "batch_id" INTEGER NOT NULL,
    "row_no" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'staged',
    "errors" JSONB,
    "target_id" VARCHAR(40),

    CONSTRAINT "import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "approval_rules_tenant_id_type_key" ON "approval_rules"("tenant_id", "type");

-- CreateIndex
CREATE INDEX "approval_requests_tenant_id_status_idx" ON "approval_requests"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "approval_requests_entity_entity_id_idx" ON "approval_requests"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "import_batches_tenant_id_created_on_idx" ON "import_batches"("tenant_id", "created_on");

-- CreateIndex
CREATE INDEX "import_rows_batch_id_status_idx" ON "import_rows"("batch_id", "status");

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

