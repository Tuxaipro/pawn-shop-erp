import { describe, expect, it } from 'vitest';
import {
  batchAccruedInterest,
  daysBetween,
  releasePrincipal,
  simpleInterest,
  splitRepayment,
} from '../src/modules/repledges/bank-interest.js';

describe('daysBetween', () => {
  it('counts actual calendar days', () => {
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30);
    expect(daysBetween('2026-01-01', '2027-01-01')).toBe(365);
    expect(daysBetween('2028-01-01', '2029-01-01')).toBe(366); // leap year
    expect(daysBetween('2026-02-28', '2026-03-01')).toBe(1);
  });

  it('is never negative', () => {
    expect(daysBetween('2026-05-10', '2026-05-01')).toBe(0);
    expect(daysBetween('2026-05-10', '2026-05-10')).toBe(0);
  });
});

describe('simpleInterest', () => {
  it('uses rate % per year over 365 days', () => {
    // 1,00,000 at 9% for 365 days = 9,000
    expect(simpleInterest(100000, 9, 365)).toBe(9000);
    // 2,50,000 at 8.5% for 90 days = 5,239.73
    expect(simpleInterest(250000, 8.5, 90)).toBe(5239.73);
  });

  it('is zero without principal, rate or days', () => {
    expect(simpleInterest(0, 9, 30)).toBe(0);
    expect(simpleInterest(100000, 0, 30)).toBe(0);
    expect(simpleInterest(100000, 9, 0)).toBe(0);
  });
});

describe('batchAccruedInterest', () => {
  const batch = { balance: 300000, ratePercent: 10, pledgeDate: '2026-01-01', releaseDates: [] as string[] };

  it('accrues from the pledge date when nothing was released', () => {
    const r = batchAccruedInterest(batch, '2026-04-11');
    expect(r.interestFrom).toBe('2026-01-01');
    expect(r.days).toBe(100);
    expect(r.interest).toBe(8219.18);
  });

  it('accrues on the remaining balance from the last release', () => {
    const r = batchAccruedInterest(
      { ...batch, balance: 200000, releaseDates: ['2026-02-01', '2026-03-03', '2026-02-15'] },
      '2026-04-02'
    );
    expect(r.interestFrom).toBe('2026-03-03');
    expect(r.days).toBe(30);
    expect(r.interest).toBe(1643.84);
  });

  it('is zero on a date before the last release', () => {
    expect(batchAccruedInterest({ ...batch, releaseDates: ['2026-03-01'] }, '2026-02-01').interest).toBe(0);
  });
});

describe('releasePrincipal', () => {
  it('is the selected deposits, capped at the balance', () => {
    expect(releasePrincipal(50000, 200000, false)).toBe(50000);
    expect(releasePrincipal(250000, 200000, false)).toBe(200000);
  });

  it('is the whole balance when the last pledges leave', () => {
    expect(releasePrincipal(40000, 45000.5, true)).toBe(45000.5);
  });
});

describe('splitRepayment', () => {
  it('pays interest first, the rest is principal', () => {
    expect(splitRepayment(51000, 1000)).toEqual({ interest: 1000, principal: 50000 });
  });

  it('uses the interest staff entered', () => {
    expect(splitRepayment(51000, 1000, 1200)).toEqual({ interest: 1200, principal: 49800 });
  });

  it('never splits more than was repaid', () => {
    expect(splitRepayment(500, 1000)).toEqual({ interest: 500, principal: 0 });
  });
});
