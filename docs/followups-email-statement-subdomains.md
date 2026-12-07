# Follow-ups: renewal limit, portal link and ticket PDF, customer email, bank statement matching, shop sub-domains, languages

## Set up

```bash
npm run install:all          # installs packages in pawn-ts, pawn-erp, admin-api and admin-web
npm run db:migrate            # migration 6_email_ticket (email settings columns)
# restart the API, the worker and the ERP app
```

## What changed

| Area | Where | Notes |
|---|---|---|
| **Renewal above the limit** | Renew & close → Renew loan | Shows the valuation at the renewal date's gold rate. When the new amount is above the loan-to-value limit, a box asks for a reason; owners and branch managers renew directly, others send it for approval (same rule as new loans). Older loans with only a net weight are valued on the net weight. |
| **Portal link in the due reminder** | WhatsApp template `interest_due_link` | When the shop's plan has the customer portal, the reminder carries the link to see or pay the loan. WhatsApp uses it only after Meta approves `pawn_interest_due_link`; until then the plain reminder goes out. Email always has the link. |
| **Pawn ticket PDF** | Customer portal → each loan → "Download pawn ticket (PDF)"; attached to the new-loan email | English copy for the customer's records. The QR holds only the packet number, the mobile number is partly hidden. The printed ticket at the counter stays the original. |
| **Email to customers** | Settings → WhatsApp & email → Email to customers | Off by default. Customers with an email address get each message by email too (subject and text in their language). **Shared**: our mail server sends in the shop's name; replies go to the shop's address. **Own**: the shop's SMTP (Gmail app password, Zoho, Outlook…); the password is stored encrypted. "Send test email" checks the settings. One-time codes are never emailed. |
| **Bank statement matching** | UPI payments → Bank statement | Upload the bank's CSV/Excel export. Credits are matched to waiting UPI requests by the payment code in the narration, the customer's UTR, or (to check by hand) a unique amount. Tick and confirm; each goes through the normal confirmation with the UTR recorded. The file is not stored. |
| **Shop sub-domains** | `ERP_APP_URL=https://{slug}.example.in` | Each shop opens at its own address. The login page shows the shop's name and accepts only that shop's staff; the portal is at `/p`. One shared address (`https://app.example.in`) still works as before, portal at `/p/<shop>`. |
| **Languages** | Help panel, printed ticket | The Help panel is now in Malayalam, Kannada, Telugu and Hindi (and the Tamil gaps are filled). The amount in words on the printed ticket follows the receipt language (Hindi, Tamil, Malayalam, Kannada, Telugu). |
| **Fonts** | Bundled with the app | No Google Fonts: Indic text shows correctly on a shop PC without internet. |

## Sub-domain set-up (production)

1. DNS: a wildcard record `*.example.in` pointing to the server.
2. TLS: a wildcard certificate for `*.example.in` (Let's Encrypt DNS challenge, or your provider).
3. Reverse proxy (nginx/Caddy) sends every `*.example.in` host to the same ERP app and API, passing the original host in `X-Forwarded-Host`.
4. API `.env`: `ERP_APP_URL=https://{slug}.example.in`, `TRUST_PROXY=1`.
5. Admin (control plane) `.env`: the same `ERP_APP_URL`, so signup and support links open the right shop.

Reserved names that are never shops: www, app, api, admin, portal, mail, static, cdn.

**Try it locally:** set `ERP_APP_URL=http://{slug}.localhost:5174` and `TRUST_PROXY=1` in `pawn-ts/.env`, restart, then open `http://default.localhost:5174` (your shop's slug instead of `default`).

## Email set-up

- Shared server: in `pawn-ts/.env` set `EMAIL_PROVIDER=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` (e.g. `notifications@example.in`). Use the same provider chosen for the admin app (Amazon SES, ZeptoMail or Postmark). With `EMAIL_PROVIDER=console` (default) emails are only printed in the API log.
- On the hosted service a shop's own mail server must be a public host name on port 587, 465, 2525 or 25.
- Set up SPF/DKIM for the sending domain, or emails will land in spam.

## To confirm

- Submit `pawn_interest_due_link` to Meta (utility, 5 parameters).
- Help text and amount-in-words in the new languages are drafts: have a native speaker review them.
- Bank export layouts differ: try one export from each bank your shops use; send any file the matcher cannot read (header row with Date, Narration/Description and Credit/Deposit is required).
