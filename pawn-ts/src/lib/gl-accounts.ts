/**
 * The standard chart of accounts every branch gets, and the codes the app posts to.
 * Kept apart from gl-posting.ts so it has no database imports and can be unit-tested.
 */

export const GL = {
  CASH: '1000',
  /** Bank account (UPI receipts and bank payments) */
  BANK: '1010',
  LOANS_RECEIVABLE: '1100',
  CUSTOMER_PAYABLE: '2100',
  VENDORS_PAYABLE: '2110',
  BANK_BORROWINGS: '2200',
  OWNER_CAPITAL: '3000',
  RETAINED_EARNINGS: '3100',
  /** Suspense equity for opening balances brought into the books */
  OPENING_BALANCE_ADJ: '3900',
  INTEREST_INCOME: '4000',
  PENALTY_INCOME: '4100',
  AUCTION_CHARGES: '4200',
  RENEWAL_FEE_INCOME: '4300',
  INTEREST_EXPENSE: '5000',
  GENERAL_EXPENSES: '5100',
  CASH_OVER_SHORT: '5900',
} as const;

export const DEFAULT_GL_ACCOUNTS = [
  { code: GL.CASH, nameEn: 'Cash', nameTa: 'பணம்', accountType: 'asset' },
  { code: GL.BANK, nameEn: 'UPI Receipts (Bank)', nameTa: 'UPI வரவு (வங்கி)', accountType: 'asset' },
  { code: GL.LOANS_RECEIVABLE, nameEn: 'Loans Receivable', nameTa: 'கடன் பெறத்தக்கது', accountType: 'asset' },
  { code: GL.CUSTOMER_PAYABLE, nameEn: 'Customer Payable', nameTa: 'வாடிக்கையாளர் செலுத்தவேண்டியது', accountType: 'liability' },
  { code: GL.VENDORS_PAYABLE, nameEn: 'Sundry creditors (vendors payable)', nameTa: 'விற்பனையாளர்களுக்குச் செலுத்தவேண்டியது', accountType: 'liability' },
  { code: GL.BANK_BORROWINGS, nameEn: 'Bank borrowings (gold loan)', nameTa: 'வங்கிக் கடன் (நகை அடமானம்)', accountType: 'liability' },
  { code: GL.OWNER_CAPITAL, nameEn: 'Owner Capital', nameTa: 'உரிமையாளர் மூலதனம்', accountType: 'equity' },
  { code: GL.RETAINED_EARNINGS, nameEn: 'Retained earnings', nameTa: 'தக்கவைத்த லாபம்', accountType: 'equity' },
  { code: GL.OPENING_BALANCE_ADJ, nameEn: 'Opening balance adjustment', nameTa: 'தொடக்க இருப்புச் சரிசெய்தல்', accountType: 'equity' },
  { code: GL.INTEREST_INCOME, nameEn: 'Interest Income', nameTa: 'வட்டி வருமானம்', accountType: 'income' },
  { code: GL.PENALTY_INCOME, nameEn: 'Penalties Income', nameTa: 'அபராத வருமானம்', accountType: 'income' },
  { code: GL.AUCTION_CHARGES, nameEn: 'Auction Charges Income', nameTa: 'விற்பனை கட்டண வருமானம்', accountType: 'income' },
  { code: GL.RENEWAL_FEE_INCOME, nameEn: 'Renewal fee income', nameTa: 'புதுப்பித்தல் கட்டண வருமானம்', accountType: 'income' },
  { code: GL.INTEREST_EXPENSE, nameEn: 'Interest Expense', nameTa: 'வட்டி செலவு', accountType: 'expense' },
  { code: GL.GENERAL_EXPENSES, nameEn: 'General expenses', nameTa: 'பொதுச் செலவுகள்', accountType: 'expense' },
  { code: GL.CASH_OVER_SHORT, nameEn: 'Cash over/short', nameTa: 'பணம் கூடுதல் / குறைவு', accountType: 'expense' },
] as const;

export interface JournalLine {
  accountCode: string;
  debit?: number;
  credit?: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Standard accounts a branch is missing, given the codes it already has. */
export function missingAccounts(existingCodes: Iterable<string>, onlyCodes?: Iterable<string>) {
  const have = new Set(existingCodes);
  const wanted = onlyCodes ? new Set(onlyCodes) : null;
  return DEFAULT_GL_ACCOUNTS.filter((a) => !have.has(a.code) && (!wanted || wanted.has(a.code)));
}

/** Renewal fee taken in cash: Dr Cash, Cr Renewal fee income. */
export function renewalFeeLines(fee: number): JournalLine[] {
  return [
    { accountCode: GL.CASH, debit: r2(fee) },
    { accountCode: GL.RENEWAL_FEE_INCOME, credit: r2(fee) },
  ];
}

/**
 * Vendor bill: Dr General expenses, Cr Vendors payable.
 * Vendor payment: Dr Vendors payable, Cr Cash (cash) or Bank (bank and UPI).
 */
export function vendorTxnLines(kind: 'bill' | 'payment', amount: number, paymentMode: string): JournalLine[] {
  const a = r2(amount);
  if (kind === 'bill') {
    return [
      { accountCode: GL.GENERAL_EXPENSES, debit: a },
      { accountCode: GL.VENDORS_PAYABLE, credit: a },
    ];
  }
  return [
    { accountCode: GL.VENDORS_PAYABLE, debit: a },
    { accountCode: paymentMode === 'cash' ? GL.CASH : GL.BANK, credit: a },
  ];
}

/** Signed cash adjustment: + cash found (Dr Cash, Cr Over/short), − cash short (the reverse). */
export function cashAdjustmentLines(amount: number): JournalLine[] {
  const a = r2(Math.abs(amount));
  return amount >= 0
    ? [
        { accountCode: GL.CASH, debit: a },
        { accountCode: GL.CASH_OVER_SHORT, credit: a },
      ]
    : [
        { accountCode: GL.CASH_OVER_SHORT, debit: a },
        { accountCode: GL.CASH, credit: a },
      ];
}

/** Money received from the bank against re-pledged gold: Dr Bank, Cr Bank borrowings. */
export function bankBorrowingLines(amount: number): JournalLine[] {
  return [
    { accountCode: GL.BANK, debit: r2(amount) },
    { accountCode: GL.BANK_BORROWINGS, credit: r2(amount) },
  ];
}

/** Principal repaid to the bank: Dr Bank borrowings, Cr Cash or Bank. */
export function bankPrincipalLines(principal: number, mode: 'cash' | 'bank'): JournalLine[] {
  return [
    { accountCode: GL.BANK_BORROWINGS, debit: r2(principal) },
    { accountCode: mode === 'cash' ? GL.CASH : GL.BANK, credit: r2(principal) },
  ];
}

/** Bank interest paid: Dr Interest expense, Cr Cash or Bank. */
export function bankInterestLines(interest: number, mode: 'cash' | 'bank'): JournalLine[] {
  return [
    { accountCode: GL.INTEREST_EXPENSE, debit: r2(interest) },
    { accountCode: mode === 'cash' ? GL.CASH : GL.BANK, credit: r2(interest) },
  ];
}

/**
 * Bank borrowing from before GL postings began, brought in at its outstanding principal:
 * Dr Opening balance adjustment, Cr Bank borrowings. Not Dr Bank: that money came in long ago.
 */
export function openingBorrowingLines(amount: number): JournalLine[] {
  return [
    { accountCode: GL.OPENING_BALANCE_ADJ, debit: r2(amount) },
    { accountCode: GL.BANK_BORROWINGS, credit: r2(amount) },
  ];
}

/**
 * What an opening borrowing entry must credit: the balance owed today plus principal already
 * repaid (and debited to 2200) since postings began, so 2200 ends at the balance owed today.
 */
export function openingBorrowingAmount(outstanding: number, principalPostedSince: number) {
  return r2(Math.max(0, outstanding) + Math.max(0, principalPostedSince));
}

/** One side of a signed amount: credit when positive, debit when negative. */
function signedCredit(accountCode: string, amount: number): JournalLine[] {
  const a = r2(amount);
  if (a > 0) return [{ accountCode, credit: a }];
  if (a < 0) return [{ accountCode, debit: -a }];
  return [];
}

/**
 * Opening capital and earlier years' profit entered in settings: Cr Owner capital and
 * Retained earnings, balanced by Opening balance adjustment. Negative figures (e.g. past
 * losses) go to the debit side. Empty when both are zero.
 */
export function openingEquityLines(capital: number, retained: number): JournalLine[] {
  const lines = [...signedCredit(GL.OWNER_CAPITAL, capital), ...signedCredit(GL.RETAINED_EARNINGS, retained)];
  const net = r2(r2(capital) + r2(retained));
  if (net > 0) lines.unshift({ accountCode: GL.OPENING_BALANCE_ADJ, debit: net });
  else if (net < 0) lines.unshift({ accountCode: GL.OPENING_BALANCE_ADJ, credit: -net });
  return lines;
}

/**
 * Lines that cancel what is already posted for a reference: the net of every earlier entry
 * per account, with debit and credit swapped. Empty when the net is already zero.
 */
export function reversalLines(posted: Array<{ accountCode: string; debit: number; credit: number }>): JournalLine[] {
  const net = new Map<string, number>();
  for (const l of posted) net.set(l.accountCode, (net.get(l.accountCode) ?? 0) + l.debit - l.credit);
  const out: JournalLine[] = [];
  for (const [accountCode, n] of net) {
    const v = r2(n);
    if (v > 0) out.push({ accountCode, credit: v });
    else if (v < 0) out.push({ accountCode, debit: -v });
  }
  return out;
}
