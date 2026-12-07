# Phase 4 — Vault & packet QR, GST & Tally, state registers, languages

## Set up

```bash
npm run install:all          # installs packages in pawn-ts, pawn-erp, admin-api and admin-web
npm run db:migrate          # regenerates the Prisma client, applies migration 5 and the "phase4" data step
# restart the API and the ERP web app
```

The `phase4` data step:

- creates a vault packet for every open loan (packet codes like `PKT-MAIN-000123`);
- adds the default tax codes;
- fills Malayalam, Kannada, Telugu and Hindi names for the standard categories and purities.

It is safe to re-run.

## What's new

| Area | Where | Notes |
|---|---|---|
| Vault & packet QR | ERP → Vault (`/vault`) | <ul><li>One packet per loan, created with the loan.</li><li>The QR holds **only the packet code**, never customer details.</li><li>Scan with a USB/Bluetooth scanner or the camera.</li><li>Use it for look-up, moving a packet to a locker or tray, bank transfer status and stock checks (expected vs scanned).</li><li>Prints 50×25 mm labels.</li></ul> |
| Release on closure | Vault → Pending releases | <ul><li>Optional setting "scan to release": a closed loan's packet must be scanned and the customer's ID checked.</li><li>Uses the `vault_release` approval rule (owner or manager).</li><li>The owner gets a WhatsApp message (`vault_release_ok`).</li></ul> |
| GST invoices | ERP → GST & Tally (`/gst`) | <ul><li>Tax invoices for charges and auction sales.</li><li>CGST + SGST within the state, IGST for buyers in another state.</li><li>GSTIN check.</li><li>Numbering per branch and financial year (`MAIN/26-27/0001`).</li><li>Cancel with a reason; invoices are never deleted.</li><li>An auction can be pre-filled into an invoice.</li></ul> |
| GSTR-1 data | GST → Invoices | CSV files for B2B, B2CS, HSN and documents for your accountant or the GST offline tool. |
| Tally | GST → Tally & day book | <ul><li>Ledger masters XML: import once.</li><li>Vouchers XML for loans, part payments, closures, the cash book, bank deposits and auctions.</li><li>Day-book Excel.</li><li>Ledger names can be edited per branch.</li></ul> |
| State registers | ERP → State registers (`/registers`) | <ul><li>Tamil Nadu, Kerala, Karnataka and Andhra Pradesh.</li><li>Pledge register, notice of sale and account of sale, printed bilingually or as Excel.</li><li>Licence expiry reminder 60 days ahead on the dashboard.</li><li>The legal interest cap is enforced on interest schemes.</li></ul> |
| Branch settings | Settings → Branches | State, GSTIN, licence number and expiry, interest cap, receipt language. |
| Languages | Language switcher, Settings → Preferences | <ul><li>Malayalam, Kannada, Telugu and Hindi are added to English and Tamil; choose which ones staff see.</li><li>Each customer has a preferred language for WhatsApp messages.</li><li>Masters have "other languages" names.</li></ul> |

## Please confirm before going live

1. **GST rates and HSN/SAC codes** (Settings in GST & Tally) with your CA.
   - Defaults: auction gold/silver 7113 at 3%.
   - Service and notice charges 997113 at 18%.
   - Loan interest exempt.
2. **Register form numbers.** Each state's register shows "Form no. to be confirmed" until it is checked against the current state rules.
3. **Translations** (ml, kn, te, hi) are drafts.
   - Please have a native speaker review them, especially the legal wording on pawn tickets and registers.
   - Run `npm --prefix pawn-erp run i18n:check` after editing; it reports missing keys and placeholder mismatches.
4. **Help panel and amount in words** are now translated too (see docs/followups-email-statement-subdomains.md).
5. **WhatsApp templates.** Submit `vault_release_ok` and the new-language template bodies to Meta for approval before they are used. Until approved, messages fall back to English or Tamil.
6. **Camera scanning** uses the browser's BarcodeDetector. It works in Chrome and Edge on Android and desktop; on other browsers use a USB or Bluetooth scanner or type the code.
7. **Fonts** are bundled with the app (no internet needed).

## Developer notes

New backend modules:

- `pawn-ts/src/modules/vault`
- `pawn-ts/src/modules/gst` (GST and Tally)
- `pawn-ts/src/modules/registers`
- Pure helpers in `pawn-ts/src/lib/{packet-code,gst,tally,registers,localized-name,master-translations}.ts`

Tests:

- `tests/phase4.test.ts` (unit)
- `tests-integration/phase4.test.ts` (integration)

Feature flags: `vault`, `gst` and `registers` follow plan entitlements.
