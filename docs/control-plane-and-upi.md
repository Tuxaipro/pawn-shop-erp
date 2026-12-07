# Control plane, signup, billing, UPI and the customer portal (Phase 3)

## What is where

| Folder | What it is | Dev address |
|---|---|---|
| `pawn-ts` | Shop ERP API (unchanged role) | http://localhost:3002 |
| `pawn-erp` | Shop ERP web app + customer portal (`/p/<shop id>`) | http://localhost:5174 |
| `admin-api` | Control plane: clients, plans, CRM, billing, signup, webhooks. Own database `pawn_admin` | http://localhost:3010 |
| `admin-web` | Admin panel for the Cyberzio team | http://localhost:5175 |
| `landing` | Public site: landing page, signup, sign-in (static, served by admin-api in dev) | http://localhost:3010 |

The ERP never handles Cyberzio's money. It reads its plan from the control plane (signed with Cyberzio's Ed25519 key) and the control plane creates shops through the ERP's internal API (signed with a shared secret).

## First-time setup (development)

1. `npm run admin:install`
2. Database: the Docker database creates `pawn_admin` on first start (`deploy/postgres-init`). On an existing database run once: `CREATE DATABASE pawn_admin;`
3. `cp admin-api/.env.example admin-api/.env`, then `npm run keys:generate` and paste the printed lines into `admin-api/.env` and `pawn-ts/.env` (same `CONTROL_PLANE_SECRET` in both).
4. `npm run admin:migrate` (tables + default plans), then `npm run admin:create -- --email you@example.com --name "Your Name"`
5. `npm run dev` now also starts the admin API, its worker and the admin panel.

`GATEWAY_MOCK=1` (development only) gives a test gateway page, so signup and renewals can be tried without real money. The server refuses it when `NODE_ENV=production`.

## Signup → paid → shop ready

1. Landing page → **Sign up**: owner, shop, mobile (WhatsApp code), email, password, state, branches. The password is stored only as a bcrypt hash and passed to the ERP as the hash.
2. Plan, cycle, branches and data migration → the total is shown (no GST).
3. **Pay** creates receipt `PR-YYYY-NNNN` and opens the gateway: Razorpay registration link (UPI AutoPay + first payment) or Cashfree subscription checkout. Above the AutoPay limit (`AUTOPAY_PER_DEBIT_LIMIT`, ₹15,000) a one-time payment link is used instead.
4. Only the gateway **webhook** marks it paid (never the browser redirect). Then the shop is created in the ERP, the plan pushed, the receipt PDF emailed, and the page shows **Open my shop** (a 2-minute, single-use sign-in link).
5. Abandoned signups get reminders after 1 hour and 24 hours; unpaid ones are removed after 30 days.

## Billing job (admin-api worker, hourly, safe to run again)

- A day before each renewal: receipt + pre-debit notice (email + WhatsApp; the gateway sends the official notice).
- On the day (≥ 24 h after the notice): debit on the mandate, receipt number as the idempotency key.
- Failure: retries on day 1, 3 and 7 with a pay link, then 3 grace days, then **read-only**: the ERP blocks new loans, renewals into new loans and reloans; viewing, payments and closures still work. Paying restores it immediately.
- Branch/plan changes mid-period: more branches are allowed at once; the difference for the rest of the period is added to the next charge. If the new charge exceeds the mandate ceiling, the owner is sent a new AutoPay approval.
- Mandate revoked in the UPI app → webhook → owner asked to approve a new one.

## Gateways — before going live

Enter keys in **Admin → Billing & gateways** (stored encrypted). Webhook URLs: `<PUBLIC_SITE_URL>/v1/webhooks/razorpay` and `/v1/webhooks/cashfree`.

The adapters follow Razorpay "Recurring Payments – UPI" (registration links, `payments/create/recurring`, `token.*` and `payment.*` events) and Cashfree Subscriptions with `ON_DEMAND` plans (`/pg/subscriptions`, `/subscriptions/pay`). **Run every step in each gateway's test mode and compare with their current API reference before switching to live**; field names change between API versions. Enable UPI AutoPay on both merchant accounts first.

## UPI collection (shops)

- **Settings → UPI**: each branch's UPI ID and payee name (a ₹1 test QR is shown).
- **UPI payments**: find the receipt, choose interest / part payment / close, show the QR (exact amount, valid until midnight). Staff confirm with the **UTR from the shop's own bank app**; a UTR can be used once per branch. Reject with a reason.
- UPI money is kept out of the cash book (day close shows it separately) and, with the GL module on, posts to account 1010 "UPI Receipts (Bank)".
- Loan detail has a **Collect by UPI** button. A loan closed from the portal shows **Gold handed over** after the ID check.

## Customer portal

`https://<erp address>/p/<shop id>` — mobile number → 6-digit WhatsApp code (template `pawn_portal_otp`, authentication category; in development the code is printed in the API log). 15-minute session, 3 codes and 5 wrong tries per 15 minutes. Customers see open loans, interest due today, closing amount, pay by UPI (QR or "Open UPI app" on phones) and tap **I've paid**; staff confirm from **UPI payments → Waiting to confirm**.

## Plans and features

Plans are edited in **Admin → Plans & features**; saving makes a new version for new signups. Default features (placeholders until pricing is approved): Starter = WhatsApp, UPI, portal; Business adds re-pledge, auctions, vault, accounts, investments, approvals, registers; Enterprise adds GST/Tally and API. Features not in the plan are hidden in the ERP menu and refused by the API; manager approvals do not apply on plans without them.

On-premise installs read the same limits from the licence file instead.

## Admin panel roles

owner (everything), sales (CRM, clients view), support (clients, migrations, **login as client** — always with a reason, logged in both audit logs, 60-minute session, banner shown in the shop), finance (billing, gateways). 2-step sign-in (authenticator app) from **My account**.

## Email

`EMAIL_PROVIDER=smtp` with SMTP settings for Amazon SES, Zoho ZeptoMail or Postmark; `console` prints mails in development. Sent: welcome, payment receipts (PDF), pre-debit notices, failed payments, read-only warning, AutoPay cancelled, signup reminders, team alerts (`TEAM_EMAIL`). Set up SPF, DKIM and DMARC for the sending domain.

## WhatsApp templates for owners (shared platform number)

`pe_signup_otp` (authentication), `pe_predebit_notice`, `pe_payment_failed`, `pe_signup_resume`, `pe_mandate_revoked` — submit in WhatsApp Manager; until approved, messages are only logged.

## Not done yet

- WhatsApp interest reminders do not yet carry a link to the portal pay page (needs a template with a URL button).
- Pawn ticket PDF in the portal; email receipts from shops to their customers.
- Bank statement CSV import for automatic UPI matching.
- Subdomain routing (`<shop>.<domain>`) needs the domain and a wildcard certificate; until then `ERP_APP_URL` is one address for all shops.
