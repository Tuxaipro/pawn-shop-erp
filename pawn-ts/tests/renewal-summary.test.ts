import { describe, expect, it } from 'vitest';
import { computeLoanInterest } from '../src/lib/interest-engine.js';
import { renewalSettlement } from '../src/modules/renewals/renewal-summary.js';

describe('renewal summary', () => {
  // 10,000 at 2%/month from 1 Jan, matured 1 Apr, renewed 1 Jul; penal 1%/month.
  const calc = computeLoanInterest(
    {
      loanAmount: 10000,
      ratePerMonth: 2,
      loanDate: new Date('2024-01-01'),
      method: 'flat',
      maturityDate: new Date('2024-04-01'),
      penalRatePerMonth: 1,
      advanceInterestAmount: 200,
      partPayments: [{ amount: 1000, payDate: new Date('2024-02-01') }],
    },
    new Date('2024-07-01')
  )!;

  it('summary lines add up to the net payable', () => {
    expect(calc.penalMonths).toBeGreaterThan(0);
    expect(calc.penalInterest).toBe(Math.round(calc.penalMonths * 10000 * 0.01));
    const lines =
      calc.loanAmount + calc.interestAmount + calc.penalInterest - calc.partPaymentTotal - calc.advanceInterestCredit;
    expect(lines).toBe(calc.netPayable);
  });

  it('adds the renewal fee to what the customer pays', () => {
    const s = renewalSettlement({ netPayable: calc.netPayable, discount: 100, renewalFee: 250, newLoanAmount: 10000 });
    expect(s.dueOnOldLoan).toBe(calc.netPayable - 100);
    expect(s.totalDue).toBe(calc.netPayable - 100 + 250);
    expect(s.cashFromCustomer - s.cashToCustomer).toBe(s.totalDue - 10000);
  });

  it('fee reduces the cash handed over on a top-up', () => {
    const s = renewalSettlement({ netPayable: 11000, renewalFee: 300, newLoanAmount: 15000 });
    expect(s.cashToCustomer).toBe(3700);
    expect(s.cashFromCustomer).toBe(0);
  });

  it('treats a missing or negative fee as zero', () => {
    expect(renewalSettlement({ netPayable: 5000, newLoanAmount: 5000 }).totalDue).toBe(5000);
    expect(renewalSettlement({ netPayable: 5000, renewalFee: -10, newLoanAmount: 5000 }).renewalFee).toBe(0);
  });
});
