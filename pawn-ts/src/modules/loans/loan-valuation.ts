import { formatDateOnly } from '../../lib/loan-dates.js';
import {
  assessLtv,
  computeWeights,
  valueItems,
  type LtvResult,
  type ValuedItem,
  type WeightInput,
} from '../../lib/valuation.js';
import { AppError } from '../../shared/errors.js';
import type { ApprovalCheck } from '../approvals/approval-rules.js';
import { getRateMap } from '../rates/rate.service.js';
import { getLendingSettings } from '../settings/organization.service.js';
import { SILVER_PURITY_ID } from './loan.schema.js';

export interface ItemWithWeights extends WeightInput {
  purityId: number;
}

export interface LoanValuation {
  items: ValuedItem[];
  marketValue: number | null;
  ltv: LtvResult | null;
  missingPurityIds: number[];
  rateDate: string;
}

/** Silver items always use the silver purity code. */
export function effectivePurity(purityId: number, commodityType: 'gold' | 'silver') {
  return commodityType === 'silver' ? SILVER_PURITY_ID : purityId;
}

/** Weights + value + LTV for a set of items on a date (no database writes). */
export async function valueLoan(params: {
  branchId: number;
  date: Date | string;
  commodityType: 'gold' | 'silver';
  loanAmount?: number;
  items: ItemWithWeights[];
}): Promise<LoanValuation> {
  const rateDate = typeof params.date === 'string' ? params.date : formatDateOnly(params.date);
  const weighted = params.items.map((i) => ({
    ...computeWeights(i),
    purityId: effectivePurity(i.purityId, params.commodityType),
  }));
  const rates = await getRateMap(params.branchId, rateDate);
  const valued = valueItems(weighted, rates);
  const { ltvTiers } = await getLendingSettings();
  const ltv =
    valued.marketValue != null && params.loanAmount != null
      ? assessLtv(params.loanAmount, valued.marketValue, ltvTiers)
      : null;
  return { ...valued, ltv, rateDate };
}

/**
 * Enforces the lending rules for a new or changed loan amount:
 * - no rate for the day -> 422 RATE_MISSING (unless the shop turned blocking off);
 * - amount above the cap -> 422 LTV_EXCEEDED, unless an override with a reason is given.
 *   An override then needs approval (rule loan_ltv_override) unless the user may approve it.
 */
export async function enforceLendingRules(
  valuation: LoanValuation,
  opts: { override?: { reason: string } }
) {
  const { blockLoansWithoutRate } = await getLendingSettings();
  if (valuation.missingPurityIds.length && blockLoansWithoutRate) {
    throw new AppError(422, 'RATE_MISSING', `Enter today's gold/silver rate before creating a loan`, {
      date: valuation.rateDate,
      purityIds: valuation.missingPurityIds,
    });
  }
  const ltv = valuation.ltv;
  if (ltv?.exceedsCap) {
    if (!opts.override) {
      throw new AppError(422, 'LTV_EXCEEDED', `Loan amount is above the ${ltv.capPercent}% limit`, {
        marketValue: ltv.marketValue,
        eligibleAmount: ltv.eligibleAmount,
        ltvPercent: ltv.ltvPercent,
        capPercent: ltv.capPercent,
      });
    }
    return { override: true as const, reason: opts.override.reason, capPercent: ltv.capPercent, ltvPercent: ltv.ltvPercent };
  }
  return { override: false as const, reason: null };
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Approval checks for a loan amount (override, large loan, cash above the limit). */
export function loanApprovalChecks(
  loanAmount: number,
  cashPaidOut: number,
  override: { override: boolean; reason: string | null; capPercent?: number; ltvPercent?: number }
): ApprovalCheck[] {
  const checks: ApprovalCheck[] = [
    { type: 'loan_large', amount: loanAmount, reason: `Loan ${inr(loanAmount)}` },
    { type: 'cash_over_limit', amount: cashPaidOut, reason: `Cash paid out ${inr(cashPaidOut)}` },
  ];
  if (override.override) {
    checks.push({
      type: 'loan_ltv_override',
      amount: loanAmount,
      reason: `Above LTV limit: ${override.ltvPercent}% vs ${override.capPercent}% (${override.reason})`,
    });
  }
  return checks;
}

/** Columns stored on the loan for its valuation. */
export function loanValuationColumns(
  valuation: LoanValuation,
  override: { override: boolean; reason: string | null },
  userId?: number
) {
  const ltv = valuation.ltv;
  return {
    marketValue: valuation.marketValue,
    eligibleAmount: ltv?.eligibleAmount ?? null,
    ltvPercent: ltv && Number.isFinite(ltv.ltvPercent) ? ltv.ltvPercent : null,
    ltvCapPercent: ltv?.capPercent ?? null,
    ltvOverride: override.override,
    ltvOverrideReason: override.reason,
    ltvOverrideBy: override.override ? (userId ?? null) : null,
  };
}

/** Columns stored on each loan item. */
export function itemValuationColumns(item: ValuedItem) {
  return {
    grossWeight: item.grossWeight,
    stoneWeight: item.stoneWeight,
    wastageWeight: item.wastageWeight,
    netWeight: item.netWeight,
    rateApplied: item.rateApplied,
    itemValue: item.itemValue,
  };
}
