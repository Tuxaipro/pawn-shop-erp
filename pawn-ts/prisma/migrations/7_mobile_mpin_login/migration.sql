-- Staff sign in with their mobile number and a 6-digit MPIN; email and passwords are no longer used.
-- email and password_hash stay (now optional and unused) until a later cleanup migration drops them.
ALTER TABLE "users"
  ALTER COLUMN "email" DROP NOT NULL,
  ALTER COLUMN "password_hash" DROP NOT NULL,
  ADD COLUMN "mobile_no" VARCHAR(10),
  ADD COLUMN "mpin_hash" VARCHAR(100),
  ADD COLUMN "failed_logins" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "locked_until" TIMESTAMP(3);

-- A mobile number is unique within a shop (the same person may work for two shops).
CREATE UNIQUE INDEX "users_tenant_id_mobile_no_key" ON "users"("tenant_id", "mobile_no");

-- Existing logins: take the mobile number from the linked staff record when it is a valid
-- Indian mobile and not already used by another login of the same shop. They still need an
-- MPIN, set by the owner (Users & roles) or with the reset-login command.
WITH candidates AS (
  SELECT u.id, u.tenant_id,
         right(regexp_replace(e.mobile, '\D', '', 'g'), 10) AS m
  FROM "users" u
  JOIN "employees" e ON e.user_id = u.id
),
valid AS (
  SELECT id, tenant_id, m,
         count(*) OVER (PARTITION BY tenant_id, m) AS n
  FROM candidates
  WHERE m ~ '^[6-9][0-9]{9}$'
)
UPDATE "users" u
SET "mobile_no" = v.m
FROM valid v
WHERE u.id = v.id AND v.n = 1;
