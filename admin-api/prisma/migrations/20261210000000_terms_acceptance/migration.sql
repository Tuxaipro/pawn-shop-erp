-- Record when a shop owner agreed to the terms, privacy and refund policies at sign-up.
ALTER TABLE "clients" ADD COLUMN "terms_accepted_at" TIMESTAMP(3);
ALTER TABLE "clients" ADD COLUMN "terms_version" VARCHAR(20);
