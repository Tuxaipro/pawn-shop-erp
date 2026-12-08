/**
 * Bank interest on re-pledged gold. Pure maths, no database.
 *
 * Simple interest: principal × rate% per year × actual days / 365.
 * A batch is one bank loan: the bank charges interest on the outstanding balance, and each
 * repayment clears the interest due so far before it reduces the principal. So interest
 * accrues from the last release date (or the pledge date if nothing was released yet).
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

const DAY_MS = 86_400_000;

/** Whole days from one YYYY-MM-DD date to another; 0 if `to` is not after `from`. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / DAY_MS));
}

/** Simple interest in rupees, rounded to paise. */
export function simpleInterest(principal: number, ratePercent: number, days: number): number {
  if (principal <= 0 || ratePercent <= 0 || days <= 0) return 0;
  return round2((principal * ratePercent * days) / 100 / 365);
}

export interface BatchInterestInput {
  /** Outstanding principal now */
  balance: number;
  ratePercent: number;
  pledgeDate: string;
  /** Dates of earlier releases from this batch (interest was settled on each) */
  releaseDates: string[];
}

/** Interest due on a batch's outstanding principal from the last settlement up to `asOf`. */
export function batchAccruedInterest(b: BatchInterestInput, asOf: string) {
  const interestFrom = b.releaseDates.reduce((last, d) => (d > last ? d : last), b.pledgeDate);
  const days = daysBetween(interestFrom, asOf);
  return { interestFrom, days, interest: simpleInterest(b.balance, b.ratePercent, days) };
}

/**
 * Principal the bank wants back for the gold being released: the selected pledges' deposits,
 * or the whole balance when the last pledges leave. Never more than the balance.
 */
export function releasePrincipal(selectedDeposits: number, balance: number, releasingAll: boolean): number {
  if (releasingAll) return round2(Math.max(0, balance));
  return round2(Math.max(0, Math.min(selectedDeposits, balance)));
}

/**
 * Splits a repayment into interest (paid first) and principal.
 * `interestPaid` is what staff say went to interest; defaults to the interest due.
 */
export function splitRepayment(amountRepaid: number, interestDue: number, interestPaid?: number) {
  const interest = round2(Math.max(0, Math.min(amountRepaid, interestPaid ?? interestDue)));
  return { interest, principal: round2(Math.max(0, amountRepaid - interest)) };
}
