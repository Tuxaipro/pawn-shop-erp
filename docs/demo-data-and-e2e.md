# Demo data and end-to-end tests

## Demo shops (one per plan)

| Plan | Shop | Branches | Logins (mobile numbers; every MPIN is `482916`) |
|---|---|---|---|
| Starter | Kabilan Pawn Shop (`demo-starter`) | 1 | owner 9810000001, cashier 9810000002 (Starter allows 2 staff logins) |
| Business | Sri Murugan Bankers (`demo-business`) | 2 | owner 9820000001, manager …02, cashier …03, appraiser …04, accountant …05, auditor …06 |
| Enterprise | Sri Lakshmi Gold Finance (`demo-enterprise`) | 3 | the same six roles at 98300000NN (01–06), plus Suresh …07, Divya …08 (RS Puram) and Karthik …09 (North) |

These logins are for local and test use only. Sign in at `http://<shop-id>.localhost:5175`. Seed one shop with
`npm run db:seed-demo -- --shop demo-business`.

Each branch gets pledges in every state: given today, due today, overdue (5–60 days), ready for auction (over 90 days past the renew-by date), at a bank (with a re-pledge batch), open and closed. It also gets interest payments over the last 7 days, today's opening cash and expenses, vault packets, today's gold rate, customers with and without KYC, one on the watch-list, and some not opted in to WhatsApp. Every shop also gets two staff pay advances. Business and Enterprise also get two pending approvals (a delete and an interest waiver), an auction notice and three investors. The second branch's licence expires in 40 days, so the renewal reminder shows.

The control plane gets the three clients with their real, signed plan entitlements, paid first receipts, a failed ₹599 debit for Business (so the failed-payment banner shows), usage, migrations, and five CRM leads. Two of the leads have follow-ups due today and one was lost for a stated reason.

### Load it

1. Start both APIs (`npm run dev`, or the pawn-ts and admin-api dev servers). The control plane provisions the shops through the ERP API.
2. From the repo root, run `npm run seed:demo`. This runs admin-api `seed:demo`, then pawn-ts `db:seed-demo`.

Running it again is safe, because a shop that already has demo data is skipped. To start fresh, reset the ERP database, delete the `demo-%` clients in the control plane, and run the seed again.

Without the control plane, run `npm run seed:demo:erp-only`. It creates the three shops directly, and they get every feature, because no plan limits apply to a shop with no entitlements.

## End-to-end tests (Playwright)

```
npm run e2e:install      # once
npm run seed:demo        # fresh demo data
npm run test:e2e
```

The tests expect the ERP on http://localhost:5174, admin-web on :5175, the ERP API on :3002 and the site on :3010. To use other addresses, set `ERP_URL`, `ADMIN_URL`, `API_URL` and `SITE_URL`. The admin login is read from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

The tests cover:

- **Menus and dashboards for every Business role.** Each role sees the right sidebar items and dashboard blocks, and the auditor is read-only.
- **Starter plan limits.** The Business menu items are hidden, the server returns 403 for vault, auctions, registers and GST, and adding a third staff login is refused.
- **Enterprise plan.** The owner gets GST & Tally and the head-office table with three branches.
- **Server-side role checks.** A cashier cannot list users.
- **Dashboard.** The attention tabs work, the counts match the Pledges list, "Collect" opens the payment screen, and the cash drawer adds up.
- **Pledges.** The filter chips work and the Excel export downloads.
- **Customers.** The quick filters work.
- **Approvals.** The owner can approve a pending request. This test changes data, so it is skipped once the demo request has been used.
- **Users & roles and Subscription pages.**
- **Admin.** The overview, CRM follow-ups, lost reasons and clients show.
- **Landing.** The plans load, the yearly switch works, the demo form is validated, and Sign up opens.
- **Redesigned screens.** New pledge, loan detail, collect payment, cash & close day, reports, gold rate & schemes, WhatsApp, import, pay advances, bank re-pledge, auctions, investments and customer profile each show their main sections.
- **Cash payment.** A part payment saved from the Collect screen shows up on the loan.
