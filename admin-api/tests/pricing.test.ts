import { describe, expect, it } from 'vitest';
import {
  canChargeOnMandate,
  firstPayment,
  mandateMax,
  migrationFee,
  monthlyPrice,
  nextRetryOffset,
  periodPrice,
  prorateBranchChange,
  yearlySaving,
  type PlanPrice,
} from '../src/billing/pricing.js';

const starter: PlanPrice = { code: 'starter', name: 'Starter', basePrice: 999, includedBranches: 1, extraBranchPrice: 0, maxBranches: 1, yearlyMonths: 10, yearlyPrice: null };
const business: PlanPrice = { code: 'business', name: 'Business', basePrice: 2499, includedBranches: 2, extraBranchPrice: 599, maxBranches: 6, yearlyMonths: 10, yearlyPrice: null };
const enterprise: PlanPrice = { code: 'enterprise', name: 'Enterprise', basePrice: 6999, includedBranches: 1, extraBranchPrice: 0, maxBranches: null, yearlyMonths: 10, yearlyPrice: 59990 };

describe('plan prices', () => {
  it('matches the agreed price list', () => {
    expect(monthlyPrice(starter, 1)).toBe(999);
    expect(periodPrice(starter, 1, 'yearly').amount).toBe(9990);
    expect(monthlyPrice(business, 2)).toBe(2499);
    expect(monthlyPrice(business, 3)).toBe(3098);
    expect(monthlyPrice(business, 5)).toBe(4296);
    expect(periodPrice(business, 2, 'yearly').amount).toBe(24990);
    expect(periodPrice(business, 3, 'yearly').amount).toBe(30980);
    expect(periodPrice(enterprise, 12, 'monthly').amount).toBe(6999);
    expect(periodPrice(enterprise, 12, 'yearly').amount).toBe(59990);
  });
  it('refuses more branches than the plan allows', () => {
    expect(() => periodPrice(starter, 2, 'monthly')).toThrow(/up to 1/);
    expect(() => periodPrice(business, 7, 'monthly')).toThrow(/up to 6/);
  });
  it('yearly saving for 3 Business branches', () => {
    expect(yearlySaving(business, 3)).toEqual({ monthlyYear: 37176, yearly: 30980, saving: 6196 });
  });
});

describe('migration and first payment', () => {
  it('fee by branches; half on yearly; free from our older software', () => {
    expect([1, 2, 3, 4, 6, 7].map((b) => migrationFee(b, 'monthly', 'excel'))).toEqual([2999, 5999, 5999, 9999, 9999, 14999]);
    expect([1, 3, 6, 9].map((b) => migrationFee(b, 'yearly', 'legacy_dump'))).toEqual([1499, 2999, 4999, 7499]);
    expect(migrationFee(5, 'monthly', 'cyberzio_legacy')).toBe(0);
    expect(migrationFee(5, 'monthly', 'none')).toBe(0);
  });
  it('first payment = first month + migration (design example: ₹9,097)', () => {
    expect(firstPayment(business, 3, 'monthly', 'legacy_dump').amount).toBe(9097);
  });
});

describe('AutoPay', () => {
  it('mandate is 1.5× rounded up to ₹1,000, capped at the per-debit limit', () => {
    expect(mandateMax(3098, 15000)).toBe(5000);
    expect(mandateMax(999, 15000)).toBe(2000);
    expect(mandateMax(6999, 15000)).toBe(11000);
    expect(mandateMax(59990, 15000)).toBe(15000);
  });
  it('charges above the mandate or limit go by payment link', () => {
    expect(canChargeOnMandate(3098, 5000, 15000)).toBe(true);
    expect(canChargeOnMandate(5600, 5000, 15000)).toBe(false);
    expect(canChargeOnMandate(24990, 15000, 15000)).toBe(false);
    expect(canChargeOnMandate(999, null, 15000)).toBe(false);
  });
  it('branch added half-way through the month', () => {
    expect(prorateBranchChange(business, 'monthly', 3, 4, 15, 30)).toBe(300);
    expect(prorateBranchChange(business, 'monthly', 4, 3, 15, 30)).toBe(-300);
    expect(prorateBranchChange(business, 'monthly', 2, 3, 0, 30)).toBe(0);
  });
  it('retries on day 1, 3 and 7, then stop', () => {
    expect([1, 2, 3, 4].map(nextRetryOffset)).toEqual([1, 3, 7, null]);
  });
});
