# Approvals (maker-checker) and data import

## Approvals

Some actions need a second person. The rules live in **Settings → Approval rules** (owner only):

| Action | Default | Who approves |
|---|---|---|
| Loan above the LTV limit | always | owner or branch manager |
| Large loan | above ₹2,00,000 | owner |
| Edit of a loan dated before today | always | owner or branch manager |
| Loan delete | always | owner |
| Interest discount (close / renew) | above ₹500 | owner |
| Auction sale | always | owner or branch manager |
| Cash paid out above the shop cash limit | uses the shop cash limit | owner |

How it works:

- A service checks the rules (`requireApproval`). Someone whose role can approve a rule is never stopped by it, so the owner acts directly.
- Otherwise nothing is changed. The route stores an `approval_requests` row with what is needed to repeat the action and answers **202** `{ approvalRequired, approvalRequestId, types }`. The web app shows "Sent for approval" and opens **Approvals**.
- The security PIN is never stored (every `securityPin` key is removed from the stored payload). An approved request runs without asking for the PIN again.
- Approving runs the action as the person who asked, using the handlers in `src/modules/approvals/approval-executors.ts`. The request is claimed first, so a double click cannot run it twice. If the action fails (for example the loan was closed meanwhile) the request is marked `failed` with the reason.
- Nobody can approve their own request. Rejecting needs a reason. Requests not decided by midnight (India time) expire.

To put another action behind approval: add a type in `approval-rules.ts`, call `requireApproval([...], ctx)` in the service, wrap the route in `runWithApproval`, and register an executor.

## Data import (Settings → Data import)

Owner only (`imports.write`). CSV or Excel (.xlsx, first sheet, first row = headers). Templates can be downloaded from the screen.

Order: **customers → loans → part payments → bank deposits** (later files look up records loaded by earlier ones).

1. **Upload and check** — rows are stored in `import_rows` and checked: masters must match (item category and item name, purity), mobile + name not already present, receipt numbers unique in the branch, net weight > 0, no future dates, customers/loans must exist. Nothing is added to the shop's data yet. Rows with errors can be downloaded as CSV with an `errors` column, fixed and uploaded again.
2. **Load** — the rows are checked again, then added. Loans come in as they were in the old software: no new valuation, no WhatsApp message, closed loans stay closed. Aadhaar numbers are encrypted the same way as the customer screen.
3. **Totals loaded** — counts, principal lent and outstanding, gold/silver weight in open loans, open re-pledges. Compare with the old software's reports.
4. **Roll back** — removes only what that file added. Refused when something was built on top since (roll back later files first; loans closed, renewed or edited after the import must be corrected by hand).

Loans: one row per item; rows with the same `receipt_no` form one loan, with the loan details on the first row. `receipt_no` must be digits. `customer_ref` is the `legacy_ref` from the customer file, or the customer number already in this software. If `interest_rate` is blank, the branch's interest slab is used.

A direct importer for another pawn software's database (MySQL/SQL dump) will be added once a masked sample is available.
