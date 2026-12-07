/** Legacy interestCalculationAmt() — pure calculation with optional part payments */

export function calculateInterestMonths(loanDate: Date, asOf: Date = new Date()) {
  const start = new Date(loanDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(asOf);
  end.setHours(0, 0, 0, 0);

  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();

  if (days < 0) {
    months -= 1;
    days += new Date(end.getFullYear(), end.getMonth(), 0).getDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  let totMonth = years * 12 + months;
  if (days > 0) {
    totMonth += days <= 3 ? 0.5 : 1;
  } else if (days === 0 && totMonth === 0) {
    totMonth = 0.5;
  }

  return { years, months, days, totMonth };
}

export function calculateInterestAmount(
  loanAmount: number,
  interestRate: number,
  loanDate: Date,
  partPaymentTotal = 0,
  asOf: Date = new Date()
) {
  if (loanAmount <= 0) {
    return { status: 0 as const, error: 'Invalid loan amount' };
  }

  const { years, months, days, totMonth } = calculateInterestMonths(loanDate, asOf);

  if (totMonth <= 0) {
    return { status: 0 as const, error: 'Invalid total amount' };
  }

  const perMonthInterest = (loanAmount * interestRate) / 100;
  const interestAmount = Math.round(totMonth * perMonthInterest);
  const totalPayable = Math.round(loanAmount + interestAmount);
  const netPayable = Math.max(0, totalPayable - partPaymentTotal);

  return {
    status: 1 as const,
    loanAmount,
    interestAmount,
    totalPayable,
    netPayable,
    totalMonths: totMonth,
    partPaymentTotal,
    dateBreakdown: `years = ${years}, months = ${months}, days = ${days}`,
    halfMonthInterest: Math.round(perMonthInterest / 2),
  };
}

export function calculatePartPaymentRemaining(
  loanAmount: number,
  interestRate: number,
  loanDate: Date,
  existingPayments: number[],
  asOf: Date = new Date()
) {
  const partPaymentTotal = existingPayments.reduce((s, a) => s + a, 0);
  const calc = calculateInterestAmount(loanAmount, interestRate, loanDate, partPaymentTotal, asOf);
  if (calc.status === 0) return calc;
  return {
    ...calc,
    remainingPayable: calc.netPayable,
  };
}

// ─── Interest options (flat / reducing balance, advance, penal) ────────────────

export type InterestMethod = 'flat' | 'reducing';

export interface LoanInterestTerms {
  loanAmount: number;
  /** Monthly interest rate in percent, e.g. 2 for 2% a month. */
  ratePerMonth: number;
  loanDate: Date;
  method: InterestMethod;
  /** Maturity (renewal) date; penal interest runs after it. */
  maturityDate?: Date | null;
  penalRatePerMonth?: number;
  /** Interest deducted at disbursal; credited back on the closing bill. */
  advanceInterestAmount?: number;
  partPayments?: Array<{ amount: number; payDate: Date }>;
}

/** Months between the loan date and `d` by the shop's rounding rule; 0 on the loan date itself. */
function monthsFrom(loanDate: Date, d: Date): number {
  const a = new Date(loanDate);
  a.setHours(0, 0, 0, 0);
  const b = new Date(d);
  b.setHours(0, 0, 0, 0);
  if (b <= a) return 0;
  return calculateInterestMonths(a, b).totMonth;
}

/**
 * Interest due on a loan as of a date.
 * - flat: rate x original amount x months; part payments are only subtracted from the total.
 * - reducing: each part payment lowers the principal from its date on.
 * - penal: an extra monthly rate on the principal still owed, for the months after maturity.
 * - advance: interest taken at disbursal is credited on the bill.
 */
export function computeLoanInterest(terms: LoanInterestTerms, asOf: Date = new Date()) {
  const P = terms.loanAmount;
  if (!(P > 0)) return null;
  const r = terms.ratePerMonth / 100;
  const payments = [...(terms.partPayments ?? [])].sort((x, y) => x.payDate.getTime() - y.payDate.getTime());
  const partPaymentTotal = payments.reduce((s, p) => s + p.amount, 0);
  const totalMonths = calculateInterestMonths(terms.loanDate, asOf).totMonth;
  if (!(totalMonths > 0)) return null;

  let interestAmount: number;
  let principalOutstanding: number;
  const splits: Array<{ principalPart: number; interestPart: number }> = [];

  if (terms.method === 'reducing') {
    let balance = P;
    let interest = 0;
    let prevMonths = 0;
    for (const p of payments) {
      if (p.payDate > asOf) break;
      const m = monthsFrom(terms.loanDate, p.payDate);
      interest += balance * r * Math.max(0, m - prevMonths);
      prevMonths = Math.max(prevMonths, m);
      const principalPart = Math.min(p.amount, balance);
      balance -= principalPart;
      splits.push({ principalPart, interestPart: p.amount - principalPart });
    }
    interest += balance * r * Math.max(0, totalMonths - prevMonths);
    interestAmount = Math.round(interest);
    principalOutstanding = balance;
  } else {
    interestAmount = Math.round(totalMonths * P * r);
    principalOutstanding = Math.max(0, P - partPaymentTotal);
    for (const p of payments) splits.push({ principalPart: 0, interestPart: 0 });
  }

  let penalMonths = 0;
  let penalInterest = 0;
  const penalRate = (terms.penalRatePerMonth ?? 0) / 100;
  if (penalRate > 0 && terms.maturityDate && asOf > terms.maturityDate) {
    penalMonths = calculateInterestMonths(terms.maturityDate, asOf).totMonth;
    const base = terms.method === 'reducing' ? principalOutstanding : P;
    penalInterest = Math.round(penalMonths * base * penalRate);
  }

  const advanceInterestCredit = Math.round(terms.advanceInterestAmount ?? 0);
  const totalPayable = Math.round(P + interestAmount + penalInterest);
  const netPayable = Math.max(0, totalPayable - partPaymentTotal - advanceInterestCredit);
  const { years, months, days } = calculateInterestMonths(terms.loanDate, asOf);

  return {
    method: terms.method,
    loanAmount: P,
    interestAmount,
    penalInterest,
    penalMonths,
    advanceInterestCredit,
    totalPayable,
    netPayable,
    totalMonths,
    partPaymentTotal,
    principalOutstanding,
    paymentSplits: splits,
    dateBreakdown: `years = ${years}, months = ${months}, days = ${days}`,
    halfMonthInterest: Math.round((P * r) / 2),
  };
}

/** Interest taken at disbursal: months x monthly interest on the loan amount. */
export function advanceInterestFor(loanAmount: number, ratePerMonth: number, months: number): number {
  if (!(months > 0)) return 0;
  return Math.round(loanAmount * (ratePerMonth / 100) * months);
}
