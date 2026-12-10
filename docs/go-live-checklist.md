# Go-live checklist

Status as of 2026-12-10, branch `feature/multi-tenant-platform`.
Items marked **(you)** need a decision, an account or a document from the business; the code side is ready for them.
Technical setup steps are in [deployment.md](deployment.md).

## 1. Brand and product

- [ ] **(you)** Final product name (the code still says "Pawn ERP" / `COMPANY_NAME=Cyberzio`).
- [ ] **(you)** Logo: SVG plus PNG at 512×512 and 192×192, and a favicon. Needed for the landing page, both web apps, the pawn ticket PDF and the WhatsApp business profile.
- [ ] **(you)** Brand colours, if they should differ from the current theme.
- [ ] Put the name and logo into landing/, pawn-erp, admin-web and the PDFs (code change once the files exist).

## 2. Domain and DNS

- [ ] **(you)** Buy the domain.
- [ ] DNS records:
  - `@` and `www` → landing site (admin-api serves `landing/`)
  - `app.` or `*.` wildcard → shop app (sub-domain login per shop slug)
  - `admin.` → admin web
  - `api.` → shop API, if not served under the app host
- [ ] Wildcard TLS certificate (Let's Encrypt DNS-01) for the shop sub-domains.
- [ ] Replace the `example.com` placeholders in the nginx vhosts under `deploy/`.

## 3. Hosting

- [ ] **(you)** Choose the provider and region (India region recommended for data residency, e.g. AWS ap-south-1 / Mumbai).
- [ ] Server: Ubuntu LTS, 2 vCPU / 4 GB to start; Node 20, nginx, PM2 (or Docker).
- [ ] Managed PostgreSQL, or Postgres on the server with daily backups — two databases: `pawn_erp` and `pawn_admin`.
- [ ] S3 bucket for customer photos and documents (`STORAGE_DRIVER=s3`, `AWS_S3_BUCKET`, `AWS_REGION`).
- [ ] Off-server backup target for `deploy/backup/pawn-backup.sh`; test a restore once.
- [ ] Install logrotate config from `deploy/logrotate`.
- [ ] Uptime monitoring and an alert phone number.
- [ ] Firewall: only 80/443 (and SSH from your IP) open; Postgres not public.

## 4. Production secrets and settings

Generate fresh values on the server; never reuse dev values. The production start refuses weak or missing secrets.

Shop API (`pawn-ts`):
- [ ] `JWT_SECRET`, `FILE_URL_SECRET`, `DATA_ENCRYPTION_KEY` (keep a safe offline copy — lost key = unreadable Aadhaar/PAN data)
- [ ] `ADMIN_SECURITY_PIN` (not the default)
- [ ] `CONTROL_PLANE_URL`, `CONTROL_PLANE_SECRET`, `CONTROL_PLANE_PUBLIC_KEY`
- [ ] `CORS_ORIGIN`, `ERP_APP_URL`, `TRUST_PROXY`, `DEPLOYMENT_MODE=saas`

Admin API (`admin-api`):
- [ ] `ADMIN_JWT_SECRET`, `DATA_ENCRYPTION_KEY`, `CONTROL_PLANE_SECRET`, `ENTITLEMENT_PRIVATE_KEY`
- [ ] `FIRST_ADMIN_MOBILE`, `FIRST_ADMIN_MPIN`, `FIRST_ADMIN_NAME` (remove after first start)
- [ ] `PUBLIC_SITE_URL`, `ADMIN_APP_URL`, `ERP_API_URL`, `ERP_APP_URL`, `CORS_ORIGINS`
- [ ] **(you)** `COMPANY_NAME`, `COMPANY_ADDRESS`, `SUPPORT_PHONE`, `GRIEVANCE_OFFICER_NAME` (shown on `/contact` and the policy pages)
- [ ] `GATEWAY_MOCK` unset / `0` once the payment gateway is live

Run database migrations (`prisma migrate deploy`) for both apps; do **not** run the demo seed in production (seed guard blocks it).

## 5. WhatsApp (Meta Cloud API)

- [ ] **(you)** Meta Business Manager account and business verification (GST certificate / company documents).
- [ ] **(you)** A dedicated phone number not already used on WhatsApp.
- [ ] Create the WhatsApp Business app; set the display name (must match the brand) and profile photo (logo).
- [ ] Permanent system-user access token → `WA_PLATFORM_ACCESS_TOKEN`; `WA_PLATFORM_PHONE_NUMBER_ID`; `WA_APP_SECRET`; `WA_WEBHOOK_VERIFY_TOKEN`.
- [ ] Webhook URL pointed at the shop API and subscribed to message status events.
- [ ] Submit the 15 message templates for approval in each language listed in `WA_TEMPLATE_LANGUAGES` (currently `en,ta`; add `hi,kn,ml,te` if shops need them). Template text and variables: see [deployment.md](deployment.md#whatsapp-meta-cloud-api).
- [ ] Send a real test message for each template after approval.

## 6. Payments (subscriptions, UPI autopay)

- [ ] **(you)** Payment gateway account and KYC (company PAN, GST, bank account, website with policy pages live).
- [ ] Live API keys and webhook secret in admin-api; turn off `GATEWAY_MOCK`.
- [ ] Set `AUTOPAY_PER_DEBIT_LIMIT` and the plan prices.
- [ ] One real low-value payment and one refund end to end.

## 7. Legal and compliance

- [ ] **(you)** Lawyer review of `landing/privacy.html`, `terms.html`, `refund.html` (bump `TERMS_VERSION` if the terms change).
- [ ] **(you)** Name a grievance officer (DPDP Act) and publish contact details.
- [ ] **(you)** Check each target state's Money Lenders / Pawnbrokers Act: required ticket wording, interest caps, licence number on the ticket, and whether printed terms must appear on the pawn ticket.
- [ ] **(you)** Company GSTIN on subscription invoices.
- [ ] Aadhaar handling: consent note is in the customer form; confirm only masked numbers are shown and stored values stay encrypted.

## 8. Final checks before launch

- [ ] CI green on `main`; merge `feature/multi-tenant-platform` via PR.
- [ ] Sign up a real shop from the landing page → sub-domain login → create customer, loan, receipt, closure → print the pawn ticket.
- [ ] Check ₹ and Indian-language text on the pawn ticket in production.
- [ ] Security headers present (HSTS, CSP, Referrer-Policy) on all hosts.
- [ ] Backups running and one restore tested.
- [ ] Support phone answered; [USER-SUPPORT-GUIDE.md](USER-SUPPORT-GUIDE.md) shared with support staff.

## Known gaps (code, optional before launch)

- Admin payment receipt PDF (`admin-api/src/lib/receipt-pdf.ts`) still prints "Rs." and Helvetica; can reuse the pawn ticket fonts.
- Risk scoring steps 2–3 and churn score (parked).
- Email is intentionally not used (mobile + MPIN login only); leave `SUPPORT_EMAIL` / SMTP settings empty.
