-- Bank re-pledge maturity: when the bank loan falls due. Existing rows get the usual 12-month
-- bank gold-loan term from their deposit / pledge date; staff can correct it on the batch page.
ALTER TABLE "bank_pledge_batches" ADD COLUMN "maturity_date" DATE;
ALTER TABLE "bank_deposit_details" ADD COLUMN "maturity_date" DATE;

UPDATE "bank_pledge_batches" SET "maturity_date" = ("pledge_date" + INTERVAL '12 months')::date WHERE "maturity_date" IS NULL;
UPDATE "bank_deposit_details" d SET "maturity_date" = b."maturity_date"
  FROM "bank_pledge_batches" b WHERE d."batch_id" = b."id" AND d."maturity_date" IS NULL;
UPDATE "bank_deposit_details" SET "maturity_date" = ("deposit_date" + INTERVAL '12 months')::date
  WHERE "maturity_date" IS NULL AND "deposit_date" IS NOT NULL;

CREATE INDEX "bank_deposit_details_is_bank_settled_maturity_date_idx" ON "bank_deposit_details"("is_bank_settled", "maturity_date");
