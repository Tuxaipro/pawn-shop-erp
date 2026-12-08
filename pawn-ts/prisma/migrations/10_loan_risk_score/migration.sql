-- Follow-up risk score on open loans, refreshed by the nightly job.
ALTER TABLE "loan_details" ADD COLUMN "risk_score" INTEGER;
ALTER TABLE "loan_details" ADD COLUMN "risk_level" VARCHAR(10);
ALTER TABLE "loan_details" ADD COLUMN "risk_reasons" JSONB;
ALTER TABLE "loan_details" ADD COLUMN "risk_scored_on" DATE;
CREATE INDEX "loan_details_branch_id_is_settled_risk_score_idx" ON "loan_details"("branch_id", "is_settled", "risk_score");
