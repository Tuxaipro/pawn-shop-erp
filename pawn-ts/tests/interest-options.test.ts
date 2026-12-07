import { describe, expect, it } from 'vitest';
import { advanceInterestFor, calculateInterestAmount, computeLoanInterest } from '../src/lib/interest-engine.js';

const d = (s: string) => new Date(`${s}T00:00:00`);
const base = { loanAmount: 50000, ratePerMonth: 2, loanDate: d('2026-01-10') };

describe('interest options (plan examples, Rs 50,000 at 2% a month)', () => {
  it('flat: 4 months = Rs 4,000 even after a part payment', () => {
    const r = computeLoanInterest(
      { ...base, method: 'flat', partPayments: [{ amount: 20000, payDate: d('2026-03-10') }] },
      d('2026-05-10')
    )!;
    expect(r.interestAmount).toBe(4000);
    expect(r.netPayable).toBe(50000 + 4000 - 20000);
  });

  it('reducing balance: 2 x 1,000 + 2 x 600 = Rs 3,200', () => {
    const r = computeLoanInterest(
      { ...base, method: 'reducing', partPayments: [{ amount: 20000, payDate: d('2026-03-10') }] },
      d('2026-05-10')
    )!;
    expect(r.interestAmount).toBe(3200);
    expect(r.principalOutstanding).toBe(30000);
    expect(r.netPayable).toBe(30000 + 3200);
    expect(r.paymentSplits).toEqual([{ principalPart: 20000, interestPart: 0 }]);
  });

  it('advance interest of 2 months: Rs 2,000 deducted, credited on the bill', () => {
    const advance = advanceInterestFor(50000, 2, 2);
    expect(advance).toBe(2000);
    const r = computeLoanInterest({ ...base, method: 'flat', advanceInterestAmount: advance }, d('2026-05-10'))!;
    expect(r.interestAmount).toBe(4000);
    expect(r.advanceInterestCredit).toBe(2000);
    expect(r.netPayable).toBe(50000 + 4000 - 2000);
  });

  it('penal 0.5% after a 12-month maturity, closed at 14 months: Rs 14,000 + Rs 500', () => {
    const r = computeLoanInterest(
      { ...base, method: 'flat', maturityDate: d('2027-01-10'), penalRatePerMonth: 0.5 },
      d('2027-03-10')
    )!;
    expect(r.interestAmount).toBe(14000);
    expect(r.penalInterest).toBe(500);
    expect(r.totalPayable).toBe(64500);
  });

  it('a part payment on the loan date itself (reducing)', () => {
    const r = computeLoanInterest(
      { ...base, method: 'reducing', partPayments: [{ amount: 10000, payDate: d('2026-01-10') }] },
      d('2026-03-10')
    )!;
    expect(r.interestAmount).toBe(2 * 40000 * 0.02);
  });

  it('no penal before maturity, even mid-month', () => {
    const r = computeLoanInterest(
      { ...base, method: 'flat', maturityDate: d('2027-01-10'), penalRatePerMonth: 0.5 },
      d('2027-01-10')
    )!;
    expect(r.penalInterest).toBe(0);
  });

  it('existing flat loans give exactly the old result', () => {
    for (const asOf of ['2026-01-10', '2026-01-12', '2026-02-20', '2026-07-01', '2027-03-15']) {
      const old = calculateInterestAmount(50000, 2, base.loanDate, 7000, d(asOf));
      const now = computeLoanInterest(
        { ...base, method: 'flat', partPayments: [{ amount: 7000, payDate: d('2026-01-11') }] },
        d(asOf)
      )!;
      if (old.status !== 1) throw new Error('old calc failed');
      expect([now.interestAmount, now.totalPayable, now.netPayable, now.totalMonths]).toEqual([
        old.interestAmount,
        old.totalPayable,
        old.netPayable,
        old.totalMonths,
      ]);
    }
  });
});
