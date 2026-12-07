import { describe, expect, it } from 'vitest';
import { assessLtv, computeWeights, DEFAULT_LTV_TIERS, ltvCapFor, normalizeTiers, valueItems } from '../src/lib/valuation.js';

describe('net weight = gross - stone - wastage', () => {
  it('24.500 - 1.250 - 0.375 = 22.875', () => {
    expect(computeWeights({ grossWeight: 24.5, stoneWeight: 1.25, wastageWeight: 0.375 }).netWeight).toBe(22.875);
  });

  it('ignores a net weight sent by the browser when gross is given', () => {
    expect(computeWeights({ grossWeight: 10, stoneWeight: 1, netWeight: 50 }).netWeight).toBe(9);
  });

  it('older screens: net alone is taken as gross', () => {
    expect(computeWeights({ netWeight: 8.5 })).toEqual({ grossWeight: 8.5, stoneWeight: 0, wastageWeight: 0, netWeight: 8.5 });
  });

  it('rejects zero or negative net', () => {
    expect(() => computeWeights({ grossWeight: 5, stoneWeight: 3, wastageWeight: 2 })).toThrow(/less than the gross/);
    expect(() => computeWeights({ grossWeight: 0 })).toThrow(/more than 0/);
    expect(() => computeWeights({ grossWeight: 5, stoneWeight: -1 })).toThrow(/negative/);
  });
});

describe('LTV tiers (85% to 2.5 lakh, 80% to 5 lakh, 75% above)', () => {
  it('picks the tier by loan amount, boundaries inclusive', () => {
    expect(ltvCapFor(250000, DEFAULT_LTV_TIERS)).toBe(85);
    expect(ltvCapFor(250001, DEFAULT_LTV_TIERS)).toBe(80);
    expect(ltvCapFor(500000, DEFAULT_LTV_TIERS)).toBe(80);
    expect(ltvCapFor(900000, DEFAULT_LTV_TIERS)).toBe(75);
  });

  it('exactly at the cap is allowed; one rupee more is not', () => {
    // value 1,000,000 -> loan above 5 lakh -> 75% -> 750,000
    expect(assessLtv(750000, 1000000, DEFAULT_LTV_TIERS).exceedsCap).toBe(false);
    expect(assessLtv(750001, 1000000, DEFAULT_LTV_TIERS).exceedsCap).toBe(true);
  });

  it('falls back to defaults for bad settings and sorts tiers', () => {
    expect(normalizeTiers(null)).toEqual(DEFAULT_LTV_TIERS);
    expect(normalizeTiers([{ upTo: null, percent: 70 }, { upTo: 100000, percent: 90 }])).toEqual([
      { upTo: 100000, percent: 90 },
      { upTo: null, percent: 70 },
    ]);
  });
});

describe('valuation', () => {
  it('values items at the rate for their purity', () => {
    const v = valueItems(
      [
        { purityId: 1, grossWeight: 10, stoneWeight: 0, wastageWeight: 0, netWeight: 10 },
        { purityId: 3, grossWeight: 5, stoneWeight: 0, wastageWeight: 0, netWeight: 5 },
      ],
      new Map([
        [1, 7000],
        [3, 7100],
      ])
    );
    expect(v.marketValue).toBe(70000 + 35500);
    expect(v.missingPurityIds).toEqual([]);
  });

  it('reports a missing rate and gives no total', () => {
    const v = valueItems([{ purityId: 2, grossWeight: 1, stoneWeight: 0, wastageWeight: 0, netWeight: 1 }], new Map());
    expect(v.marketValue).toBeNull();
    expect(v.missingPurityIds).toEqual([2]);
  });
});
