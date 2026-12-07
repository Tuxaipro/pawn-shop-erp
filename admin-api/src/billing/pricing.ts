/**
 * Prices and amounts (whole rupees). Pure functions: tested in tests/pricing.test.ts.
 * No GST while Cyberzio is not GST-registered (receipts only).
 */
export type Cycle = 'monthly' | 'yearly';

export interface PlanPrice {
  code: string;
  name: string;
  basePrice: number;
  includedBranches: number;
  extraBranchPrice: number;
  maxBranches: number | null;
  yearlyMonths: number;
  yearlyPrice: number | null;
}

export interface Line {
  label: string;
  amount: number;
}

export class PricingError extends Error {}

export function extraBranches(plan: PlanPrice, branches: number) {
  return Math.max(0, branches - plan.includedBranches);
}

export function assertBranchesAllowed(plan: PlanPrice, branches: number) {
  if (!Number.isInteger(branches) || branches < 1) throw new PricingError('At least one branch');
  if (plan.maxBranches != null && branches > plan.maxBranches) {
    throw new PricingError(`${plan.name} allows up to ${plan.maxBranches} branch(es)`);
  }
}

/** Monthly price for this many branches. */
export function monthlyPrice(plan: PlanPrice, branches: number) {
  return plan.basePrice + extraBranches(plan, branches) * plan.extraBranchPrice;
}

/** Price of one period (a month, or a year = yearlyMonths months unless a flat yearly price is set). */
export function periodPrice(plan: PlanPrice, branches: number, cycle: Cycle): { amount: number; lines: Line[] } {
  assertBranchesAllowed(plan, branches);
  const extra = extraBranches(plan, branches);
  if (cycle === 'monthly') {
    const lines: Line[] = [{ label: `${plan.name} · monthly`, amount: plan.basePrice }];
    if (extra) lines.push({ label: `${extra} extra branch(es) × ₹${plan.extraBranchPrice}`, amount: extra * plan.extraBranchPrice });
    return { amount: sum(lines), lines };
  }
  const base = plan.yearlyPrice ?? plan.basePrice * plan.yearlyMonths;
  const lines: Line[] = [{ label: `${plan.name} · yearly`, amount: base }];
  if (extra) {
    lines.push({
      label: `${extra} extra branch(es) × ₹${plan.extraBranchPrice} × ${plan.yearlyMonths} months`,
      amount: extra * plan.extraBranchPrice * plan.yearlyMonths,
    });
  }
  return { amount: sum(lines), lines };
}

/** What a year costs on monthly billing vs yearly, for the "switch to yearly" hint. */
export function yearlySaving(plan: PlanPrice, branches: number) {
  const monthlyYear = monthlyPrice(plan, branches) * 12;
  const yearly = periodPrice(plan, branches, 'yearly').amount;
  return { monthlyYear, yearly, saving: Math.max(0, monthlyYear - yearly) };
}

export type MigrationSource = 'none' | 'excel' | 'other_software' | 'legacy_dump' | 'cyberzio_legacy';

/** Data migration fee by branch count; half on yearly plans; free from Cyberzio's own earlier software. */
export function migrationFee(branches: number, cycle: Cycle, source: MigrationSource): number {
  if (source === 'none' || source === 'cyberzio_legacy') return 0;
  const full = branches <= 1 ? 2999 : branches <= 3 ? 5999 : branches <= 6 ? 9999 : 14999;
  return cycle === 'yearly' ? Math.floor(full / 2) : full;
}

/** First payment at signup: first period + migration fee + setup fee. */
export function firstPayment(plan: PlanPrice & { setupFee?: number }, branches: number, cycle: Cycle, source: MigrationSource) {
  const period = periodPrice(plan, branches, cycle);
  const lines = [...period.lines];
  const fee = migrationFee(branches, cycle, source);
  if (fee) lines.push({ label: `Data migration (${branches} branch${branches > 1 ? 'es' : ''})`, amount: fee });
  if (plan.setupFee) lines.push({ label: 'Setup', amount: plan.setupFee });
  return { amount: sum(lines), lines };
}

/**
 * AutoPay mandate ceiling: 1.5 × the usual charge, rounded up to the next ₹1,000, capped at the
 * per-debit limit that needs no PIN. A charge above the mandate is collected by a payment link.
 */
export function mandateMax(charge: number, perDebitLimit: number) {
  return Math.min(perDebitLimit, Math.ceil((charge * 1.5) / 1000) * 1000);
}

export function canChargeOnMandate(amount: number, mandateMaxAmount: number | null, perDebitLimit: number) {
  return mandateMaxAmount != null && amount <= mandateMaxAmount && amount <= perDebitLimit;
}

/**
 * Branch count changed mid-period: the difference for the days left, added to (or taken off)
 * the next charge. Positive = owes more.
 */
export function prorateBranchChange(
  plan: PlanPrice,
  cycle: Cycle,
  fromBranches: number,
  toBranches: number,
  daysLeft: number,
  daysInPeriod: number
) {
  if (daysInPeriod <= 0 || daysLeft <= 0) return 0;
  const before = periodPrice(plan, fromBranches, cycle).amount;
  const after = periodPrice(plan, toBranches, cycle).amount;
  const v = ((after - before) * Math.min(daysLeft, daysInPeriod)) / daysInPeriod;
  return Math.sign(v) * Math.round(Math.abs(v));
}

/** Failed debit retries: 1, 3 and 7 days after the first failure. */
export const RETRY_DAYS = [1, 3, 7];
/** Days after the last retry before the shop becomes read-only. */
export const GRACE_DAYS = 3;

export function nextRetryOffset(attempts: number): number | null {
  return RETRY_DAYS[attempts - 1] ?? null;
}

function sum(lines: Line[]) {
  return lines.reduce((s, l) => s + l.amount, 0);
}
