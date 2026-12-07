/**
 * Tally Prime / ERP 9 import XML (pure). Vouchers use the shop's own ledger names; the ledger
 * masters export creates those ledgers in a blank company first.
 *
 * Tally's sign convention: a debit line has ISDEEMEDPOSITIVE=Yes and a negative AMOUNT;
 * a credit line has ISDEEMEDPOSITIVE=No and a positive AMOUNT.
 */

export type VoucherType = 'Receipt' | 'Payment' | 'Journal' | 'Contra';

export interface TallyLine {
  ledger: string;
  /** Positive = debit, negative = credit */
  amount: number;
}

export interface TallyVoucher {
  date: string; // YYYY-MM-DD
  type: VoucherType;
  number: string;
  narration: string;
  lines: TallyLine[];
}

export interface TallyLedger {
  name: string;
  parent: string;
}

export function xmlEscape(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
}

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** Drops zero lines and merges lines to the same ledger. */
export function tidyLines(lines: TallyLine[]): TallyLine[] {
  const map = new Map<string, number>();
  for (const l of lines) map.set(l.ledger, (map.get(l.ledger) ?? 0) + l.amount);
  return [...map.entries()].filter(([, a]) => Math.abs(a) >= 0.005).map(([ledger, amount]) => ({ ledger, amount: Math.round(amount * 100) / 100 }));
}

export function isBalanced(lines: TallyLine[]): boolean {
  return Math.abs(lines.reduce((s, l) => s + l.amount, 0)) < 0.005;
}

function envelope(reportName: string, company: string, body: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ENVELOPE>',
    '<HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>',
    '<BODY><IMPORTDATA>',
    `<REQUESTDESC><REPORTNAME>${reportName}</REPORTNAME>${company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${xmlEscape(company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : ''}</REQUESTDESC>`,
    '<REQUESTDATA>',
    body,
    '</REQUESTDATA>',
    '</IMPORTDATA></BODY>',
    '</ENVELOPE>',
    '',
  ].join('\n');
}

export function buildVouchersXml(company: string, vouchers: TallyVoucher[]): string {
  const body = vouchers
    .map((v) => {
      const lines = tidyLines(v.lines);
      const entries = lines
        .map((l) => {
          const debit = l.amount > 0;
          return [
            '<ALLLEDGERENTRIES.LIST>',
            `<LEDGERNAME>${xmlEscape(l.ledger)}</LEDGERNAME>`,
            `<ISDEEMEDPOSITIVE>${debit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
            `<AMOUNT>${debit ? '-' : ''}${money(Math.abs(l.amount))}</AMOUNT>`,
            '</ALLLEDGERENTRIES.LIST>',
          ].join('');
        })
        .join('\n');
      return [
        '<TALLYMESSAGE xmlns:UDF="TallyUDF">',
        `<VOUCHER VCHTYPE="${v.type}" ACTION="Create" OBJVIEW="Accounting Voucher View">`,
        `<DATE>${v.date.replace(/-/g, '')}</DATE>`,
        `<VOUCHERTYPENAME>${v.type}</VOUCHERTYPENAME>`,
        `<VOUCHERNUMBER>${xmlEscape(v.number)}</VOUCHERNUMBER>`,
        `<NARRATION>${xmlEscape(v.narration)}</NARRATION>`,
        entries,
        '</VOUCHER>',
        '</TALLYMESSAGE>',
      ].join('\n');
    })
    .join('\n');
  return envelope('Vouchers', company, body);
}

export function buildLedgerMastersXml(company: string, ledgers: TallyLedger[]): string {
  const seen = new Set<string>();
  const body = ledgers
    .filter((l) => (seen.has(l.name) ? false : (seen.add(l.name), true)))
    .map((l) =>
      [
        '<TALLYMESSAGE xmlns:UDF="TallyUDF">',
        `<LEDGER NAME="${xmlEscape(l.name)}" ACTION="Create">`,
        `<NAME.LIST><NAME>${xmlEscape(l.name)}</NAME></NAME.LIST>`,
        `<PARENT>${xmlEscape(l.parent)}</PARENT>`,
        '<ISBILLWISEON>No</ISBILLWISEON>',
        '</LEDGER>',
        '</TALLYMESSAGE>',
      ].join('\n')
    )
    .join('\n');
  return envelope('All Masters', company, body);
}

/** Ledger roles the export uses and their default Tally names and groups. */
export const DEFAULT_LEDGERS: Record<string, TallyLedger> = {
  cash: { name: 'Cash', parent: 'Cash-in-Hand' },
  upi_bank: { name: 'UPI Collections Bank', parent: 'Bank Accounts' },
  shop_bank: { name: 'Shop Bank Account', parent: 'Bank Accounts' },
  loans: { name: 'Gold Loans to Customers', parent: 'Loans & Advances (Asset)' },
  interest_income: { name: 'Interest on Gold Loans', parent: 'Direct Incomes' },
  penalty_income: { name: 'Penal Interest', parent: 'Direct Incomes' },
  auction_charges: { name: 'Auction Charges Recovered', parent: 'Indirect Incomes' },
  customer_payable: { name: 'Auction Surplus Payable', parent: 'Current Liabilities' },
  other_income: { name: 'Other Income', parent: 'Indirect Incomes' },
  expenses: { name: 'Shop Expenses', parent: 'Indirect Expenses' },
  petty_cash: { name: 'Petty Cash Expenses', parent: 'Indirect Expenses' },
  capital: { name: 'Capital Account', parent: 'Capital Account' },
  auction_sales: { name: 'Auction Sales', parent: 'Sales Accounts' },
  cgst: { name: 'Output CGST', parent: 'Duties & Taxes' },
  sgst: { name: 'Output SGST', parent: 'Duties & Taxes' },
  igst: { name: 'Output IGST', parent: 'Duties & Taxes' },
};
