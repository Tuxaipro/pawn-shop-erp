-- Email copies of customer messages (shared platform mail server or the shop's own SMTP)
ALTER TABLE "organization_settings"
  ADD COLUMN "email_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "email_mode" VARCHAR(10) NOT NULL DEFAULT 'shared',
  ADD COLUMN "email_from" VARCHAR(200),
  ADD COLUMN "smtp_host" VARCHAR(200),
  ADD COLUMN "smtp_port" INTEGER,
  ADD COLUMN "smtp_user" VARCHAR(200),
  ADD COLUMN "smtp_pass_enc" TEXT;

-- Email messages wait in the same log as WhatsApp ones
CREATE INDEX IF NOT EXISTS "notifications_channel_status_idx" ON "notifications" ("channel", "status");
