import { AppError } from '../shared/errors.js';

/**
 * Pure valuation rules (no database), shared by loans, renewals and the at-risk scan.
 *
 * Weights: Gross = Stone + Wastage + Net, so Net = Gross - Stone - Wastage.
 * Value:   Net weight x the day's rate for that purity.
 * LTV cap: by loan size (tiers), e.g. 85% up to Rs 2.5 lakh, 80% up to Rs 5 lakh, 75% above.
 */

export interface WeightInput {
  grossWeight?: number | null;
  stoneWeight?: number | null;
  wastageWeight?: number | null;
  /** Older clients send only the net weight; it is then taken as the gross weight. */
  netWeight?: number | null;
}

export interface Weights {
  grossWeight: number;
  stoneWeight: number;
  wastageWeight: number;
  netWeight: number;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Server-side net weight. Never trusts a net weight sent by the browser when gross is given. */
export function computeWeights(input: WeightInput): Weights {
  const gross = round3(Number(input.grossWeight ?? input.netWeight ?? 0));
  const stone = round3(Number(input.stoneWeight ?? 0));
  const wastage = round3(Number(input.wastageWeight ?? 0));
  if (!(gross > 0)) throw new AppError(422, 'INVALID_WEIGHT', 'Gross weight must be more than 0');
  if (stone < 0 || wastage < 0) {
    throw new AppError(422, 'INVALID_WEIGHT', 'Stone and wastage cannot be negative');
  }
  const net = round3(gross - stone - wastage);
  if (!(net > 0)) {
    throw new AppError(422, 'INVALID_WEIGHT', 'Stone + wastage must be less than the gross weight');
  }
  return { grossWeight: gross, stoneWeight: stone, wastageWeight: wastage, netWeight: net };
}

export interface LtvTier {
  /** Loan amount up to and including this value (null = no upper limit). */
  upTo: number | null;
  percent: number;
}

export const DEFAULT_LTV_TIERS: LtvTier[] = [
  { upTo: 250000, percent: 85 },
  { upTo: 500000, percent: 80 },
  { upTo: null, percent: 75 },
];

export function normalizeTiers(raw: unknown): LtvTier[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_LTV_TIERS;
  const tiers = raw
    .map((t) => ({
      upTo: t?.upTo == null ? null : Number(t.upTo),
      percent: Number(t?.percent),
    }))
    .filter((t) => Number.isFinite(t.percent) && t.percent > 0 && t.percent <= 100)
    .sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  return tiers.length ? tiers : DEFAULT_LTV_TIERS;
}

export function ltvCapFor(loanAmount: number, tiers: LtvTier[]): number {
  for (const t of tiers) {
    if (t.upTo == null || loanAmount <= t.upTo) return t.percent;
  }
  return tiers[tiers.length - 1].percent;
}

export interface ValuedItem extends Weights {
  purityId: number;
  rateApplied: number | null;
  itemValue: number | null;
}

/** Values each item at the rate for its purity. Items without a rate get null value. */
export function valueItems(
  items: Array<Weights & { purityId: number }>,
  rates: Map<number, number>
): { items: ValuedItem[]; marketValue: number | null; missingPurityIds: number[] } {
  const missing = new Set<number>();
  const valued = items.map((i) => {
    const rate = rates.get(i.purityId);
    if (rate == null) missing.add(i.purityId);
    return { ...i, rateApplied: rate ?? null, itemValue: rate == null ? null : round2(i.netWeight * rate) };
  });
  const marketValue = missing.size ? null : round2(valued.reduce((s, i) => s + (i.itemValue ?? 0), 0));
  return { items: valued, marketValue, missingPurityIds: [...missing] };
}

export interface LtvResult {
  marketValue: number;
  capPercent: number;
  eligibleAmount: number;
  ltvPercent: number;
  exceedsCap: boolean;
}

export function assessLtv(loanAmount: number, marketValue: number, tiers: LtvTier[]): LtvResult {
  const capPercent = ltvCapFor(loanAmount, tiers);
  const eligibleAmount = Math.floor((marketValue * capPercent) / 100);
  const ltvPercent = marketValue > 0 ? round2((loanAmount / marketValue) * 100) : Infinity;
  return {
    marketValue,
    capPercent,
    eligibleAmount,
    ltvPercent,
    exceedsCap: loanAmount > eligibleAmount,
  };
}
