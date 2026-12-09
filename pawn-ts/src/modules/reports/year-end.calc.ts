/**
 * Year-end report maths. Pure functions, no database, so they can be unit tested.
 * Amounts are rupees; every total is rounded to paise.
 */

export const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: number[]) => round2(xs.reduce((s, x) => s + x, 0));

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Today in India as YYYY-MM-DD. */
export function todayIst(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** Start year of the Indian financial year (1 April – 31 March) that a date falls in. */
export function fyStartYearOf(date: string): number {
  const [y, m] = date.split('-').map(Number);
  return m >= 4 ? y : y - 1;
}

/** Financial year from its start year: 2025 → 2025-04-01 .. 2026-03-31, label 2025-26. */
export function fyRange(startYear: number) {
  return {
    startYear,
    label: `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`,
    from: ymd(startYear, 4, 1),
    to: ymd(startYear + 1, 3, 31),
  };
}

/** First and last day of a month given as YYYY-MM. */
export function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { month, from: ymd(y, m, 1), to: ymd(y, m, last) };
}

/** Balance sheet date: the end of the period, or today if the period has not ended yet. */
export function asAtDate(periodEnd: string, today: string): string {
  return periodEnd > today ? today : periodEnd;
}

export type ExpenseHead = 'staff' | 'rent' | 'bank_interest' | 'other';

/** Puts a free-text expense entry under a head, by keywords (English and common Indian words). */
export function classifyExpense(description: string): ExpenseHead {
  const d = description.toLowerCase();
  if (/(salary|salaries|wage|staff|employee|bonus|incentive|\bpf\b|\besi\b|sambalam|vetan|vethanam|சம்பளம்|वेतन|तनख्वाह|ಸಂಬಳ|ശമ്പളം|జీతం)/.test(d)) return 'staff';
  if (/(rent|lease|vaadagai|kiraya|வாடகை|किराया|ಬಾಡಿಗೆ|വാടക|అద్దె)/.test(d)) return 'rent';
  if (/(bank).*(interest)|(interest).*(bank)|\bod\b|overdraft|cc interest|வங்கி வட்டி|बैंक ब्याज|ಬ್ಯಾಂಕ್ ಬಡ್ಡಿ|ബാങ്ക് പലിശ|బ్యాంక్ వడ్డీ/.test(d)) return 'bank_interest';
  return 'other';
}

/** Principal still owed: loan amount less the principal part of part payments. */
export function outstandingPrincipal(loanAmount: number, principalRepaid: number): number {
  return round2(Math.max(0, loanAmount - principalRepaid));
}

/**
 * Interest taken when a loan is closed or renewed: what the customer paid at settlement
 * less the principal still owed at that time. Never negative (a waiver below principal is not income).
 */
export function settlementInterest(collected: number, loanAmount: number, principalRepaid: number): number {
  return round2(Math.max(0, collected - outstandingPrincipal(loanAmount, principalRepaid)));
}

export interface PnlInput {
  /** Interest taken in advance on loans given in the period */
  advanceInterest: number;
  /** Interest part of part payments in the period */
  partPaymentInterest: number;
  /** Interest (incl. penal) taken on closures and renewals in the period */
  settlementInterest: number;
  /** Interest and penalty recovered from auction sales */
  auctionInterest: number;
  renewalFees: number;
  auctionCharges: number;
  otherIncome: number;
  expenses: Record<ExpenseHead, number>;
  pettyCash: number;
  vendorBills: number;
  auctionDeficit: number;
}

export interface Line {
  key: string;
  amount: number;
}

export function buildProfitAndLoss(i: PnlInput) {
  const interestReceived = sum([i.advanceInterest, i.partPaymentInterest, i.settlementInterest, i.auctionInterest]);
  const income: Line[] = [
    { key: 'interest_received', amount: interestReceived },
    { key: 'renewal_fees', amount: round2(i.renewalFees) },
    { key: 'auction_charges', amount: round2(i.auctionCharges) },
    { key: 'other_income', amount: round2(i.otherIncome) },
  ];
  const expenses: Line[] = [
    { key: 'staff', amount: round2(i.expenses.staff) },
    { key: 'rent', amount: round2(i.expenses.rent) },
    { key: 'bank_interest', amount: round2(i.expenses.bank_interest) },
    { key: 'other_expenses', amount: round2(i.expenses.other) },
    { key: 'petty_cash', amount: round2(i.pettyCash) },
    { key: 'vendor_bills', amount: round2(i.vendorBills) },
    { key: 'auction_deficit', amount: round2(i.auctionDeficit) },
  ];
  const totalIncome = sum(income.map((l) => l.amount));
  const totalExpenses = sum(expenses.map((l) => l.amount));
  return {
    income,
    expenses,
    interestBreakup: {
      advance: round2(i.advanceInterest),
      partPayments: round2(i.partPaymentInterest),
      settlements: round2(i.settlementInterest),
      auctions: round2(i.auctionInterest),
    },
    totalIncome,
    totalExpenses,
    netProfit: round2(totalIncome - totalExpenses),
  };
}

export interface BalanceSheetInput {
  cashInHand: number;
  bank: number;
  loansOutstanding: number;
  staffAdvances: number;
  otherAdvances: number;
  bankRepledgeLoans: number;
  investorCapital: number;
  ownerCashIntroduced: number;
  vendorPayables: number;
  auctionSurplusPayable: number;
  /** Profit of the year from the P&L */
  currentYearProfit: number;
  /** Owner's capital entered in settings (opening figures) */
  openingCapital?: number;
  /** Profit kept from earlier years: the entered opening figure plus profit since then up to this year */
  retainedEarnings?: number;
  /** Shown for information only, not added to the totals */
  memo: { interestReceivable: number; repledgedLoans: number };
}

/** Builds both sides and a difference line. Nothing is forced to balance. */
export function buildBalanceSheet(i: BalanceSheetInput) {
  const assets: Line[] = [
    { key: 'cash_in_hand', amount: round2(i.cashInHand) },
    { key: 'bank', amount: round2(i.bank) },
    { key: 'loans_outstanding', amount: round2(i.loansOutstanding) },
    { key: 'staff_advances', amount: round2(i.staffAdvances) },
    { key: 'other_advances', amount: round2(i.otherAdvances) },
  ];
  const liabilities: Line[] = [
    { key: 'bank_repledge_loans', amount: round2(i.bankRepledgeLoans) },
    { key: 'vendor_payables', amount: round2(i.vendorPayables) },
    { key: 'auction_surplus_payable', amount: round2(i.auctionSurplusPayable) },
    { key: 'investor_capital', amount: round2(i.investorCapital) },
    { key: 'owner_cash_introduced', amount: round2(i.ownerCashIntroduced) },
    // Only when entered, so shops that never set opening figures see the same report as before.
    ...(i.openingCapital ? [{ key: 'opening_capital', amount: round2(i.openingCapital) }] : []),
    ...(i.retainedEarnings ? [{ key: 'retained_earnings', amount: round2(i.retainedEarnings) }] : []),
    { key: 'current_year_profit', amount: round2(i.currentYearProfit) },
  ];
  const totalAssets = sum(assets.map((l) => l.amount));
  const totalLiabilities = sum(liabilities.map((l) => l.amount));
  // Positive: assets exceed what is recorded on the other side (e.g. earlier years' profit, capital not entered).
  const difference = round2(totalAssets - totalLiabilities);
  return {
    assets,
    liabilities,
    totalAssets,
    totalLiabilities,
    difference,
    balanced: Math.abs(difference) < 0.01,
    memo: {
      interestReceivable: round2(i.memo.interestReceivable),
      repledgedLoans: round2(i.memo.repledgedLoans),
    },
  };
}

/** A bank re-pledge loan (a batch, or a single pledge outside a batch). */
export interface RepledgeLoanInput {
  /** Money received from the bank */
  amount: number;
  /** Owed today (0 once the batch is closed or the pledge settled) */
  currentBalance: number;
  /** Date the loan was fully repaid (batch closed / pledge settled), if it was */
  closedOn: string | null;
  /** Principal repaid, from bank_loan_repayments */
  repayments: Array<{ date: string; principal: number }>;
  /** Releases from before repayments were split (their whole released amount counts) */
  legacyReleases: Array<{ date: string; amount: number }>;
}

/**
 * Bank re-pledge principal still owed on a date. For today it is the live balance; for an
 * earlier date it is rebuilt from the amount received less principal repaid by then.
 */
export function repledgeOwedAt(l: RepledgeLoanInput, asAt: string, isCurrent: boolean): number {
  if (isCurrent) return round2(Math.max(0, l.currentBalance));
  if (l.closedOn && l.closedOn <= asAt) return 0;
  const repaid =
    l.repayments.filter((r) => r.date <= asAt).reduce((x, r) => x + r.principal, 0) +
    l.legacyReleases.filter((r) => r.date <= asAt).reduce((x, r) => x + r.amount, 0);
  return round2(Math.max(0, l.amount - repaid));
}

/**
 * Bank account effect of re-pledges up to a date: + money received from the bank,
 * − principal and interest repaid from the bank account (cash repayments leave the drawer instead).
 */
export function repledgeBankEffect(
  received: number[],
  repayments: Array<{ paymentMode: string; principal: number; interest: number }>
): number {
  const inflow = received.reduce((x, a) => x + a, 0);
  const outflow = repayments
    .filter((r) => r.paymentMode === 'bank')
    .reduce((x, r) => x + r.principal + r.interest, 0);
  return round2(inflow - outflow);
}

/** The day before a YYYY-MM-DD date. */
export function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Opening figures are balances at the start of `asOfDate`. Profit earned in the app from that
 * date up to the start of the financial year belongs to earlier years (retained earnings).
 * Returns that range, or null when the opening date is in (or after) this financial year.
 */
export function priorProfitRange(asOfDate: string, fyFrom: string): { from: string; to: string } | null {
  if (asOfDate >= fyFrom) return null;
  return { from: asOfDate, to: dayBefore(fyFrom) };
}

/** Opening figures count only on a balance sheet dated on or after their as-of date. */
export function openingEquityApplies(asOfDate: string, asAt: string): boolean {
  return asOfDate <= asAt;
}

/** Adds up rows of numbers field by field (for a totals row). Kept to 3 decimals so gold grams survive. */
export function sumRows<K extends string>(rows: Array<Record<K, number>>, keys: readonly K[]): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const k of keys) out[k] = Math.round(rows.reduce((s, r) => s + (r[k] ?? 0), 0) * 1000) / 1000;
  return out;
}
