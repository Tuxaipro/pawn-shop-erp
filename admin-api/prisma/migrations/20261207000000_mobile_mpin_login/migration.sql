-- Sign-in by mobile + 6-digit MPIN; no email anywhere.
-- Old email/password columns stay (nullable, unused) and are dropped in a later cleanup.
-- Existing team members get a NULL mobile/MPIN and cannot sign in until re-created or reset
-- with `npm run admin:create -- --mobile ...`.

-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN "mobile" VARCHAR(10),
ADD COLUMN "mpin_hash" VARCHAR(100),
ADD COLUMN "mpin_failed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "mpin_locked_until" TIMESTAMP(3),
ALTER COLUMN "email" DROP NOT NULL,
ALTER COLUMN "password_hash" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_mobile_key" ON "admin_users"("mobile");

-- AlterTable
ALTER TABLE "clients" ADD COLUMN "mpin_hash" VARCHAR(100),
ALTER COLUMN "email" DROP NOT NULL;
