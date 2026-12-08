import { describe, expect, it } from 'vitest';
import {
  asAtDate,
  buildBalanceSheet,
  buildProfitAndLoss,
  classifyExpense,
  fyRange,
  fyStartYearOf,
  monthRange,
  outstandingPrincipal,
  settlementInterest,
  sumRows,
} from '../src/modules/reports/year-end.calc.js';

describe('financial year and month ranges', () => {
  it('FY 2025 runs 1 April 2025 to 31 March 2026', () => {
    expect(fyRange(2025)).toEqual({ startYear: 2025, label: '2025-26', from: '2025-04-01', to: '2026-03-31' });
    expect(fyRange(2099).label).toBe('2099-00');
  });

  it('dates in Jan-Mar belong to the FY that started the year before', () => {
    expect(fyStartYearOf('2026-03-31')).toBe(2025);
    expect(fyStartYearOf('2026-04-01')).toBe(2026);
  });

  it('month range handles February and leap years', () => {
    expect(monthRange('2026-02')).toEqual({ month: '2026-02', from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02').to).toBe('2028-02-29');
  });

  it('balance sheet date is today while the year is still running', () => {
    expect(asAtDate('2027-03-31', '2026-12-08')).toBe('2026-12-08');
    expect(asAtDate('2026-03-31', '2026-12-08')).toBe('2026-03-31');
  });
});

describe('loan maths', () => {
  it('outstanding principal never goes below zero', () => {
    expect(outstandingPrincipal(50000, 20000)).toBe(30000);
    expect(outstandingPrincipal(50000, 60000)).toBe(0);
  });

  it('interest on closure = amount paid less principal still owed', () => {
    // Loan 1,00,000; 10,000 principal repaid earlier; customer pays 96,500 to close.
    expect(settlementInterest(96500, 100000, 10000)).toBe(6500);
  });

  it('a waiver below principal is not negative income', () => {
    expect(settlementInterest(80000, 100000, 0)).toBe(0);
  });
});

describe('expense heads', () => {
  it('sorts entries by keywords', () => {
    expect(classifyExpense('Staff salary for March')).toBe('staff');
    expect(classifyExpense('சம்பளம் - ராஜா')).toBe('staff');
    expect(classifyExpense('Shop rent April')).toBe('rent');
    expect(classifyExpense('Bank interest on OD')).toBe('bank_interest');
    expect(classifyExpense('Tea and snacks')).toBe('other');
  });
});

describe('profit and loss', () => {
  const pnl = buildProfitAndLoss({
    advanceInterest: 1000,
    partPaymentInterest: 2500.5,
    settlementInterest: 40000,
    auctionInterest: 1500,
    renewalFees: 600,
    auctionCharges: 400,
    otherIncome: 250,
    expenses: { staff: 18000, rent: 6000, bank_interest: 1200, other: 900.25 },
    pettyCash: 300,
    vendorBills: 1000,
    auctionDeficit: 2000,
  });

  it('interest received adds every source', () => {
    expect(pnl.income[0]).toEqual({ key: 'interest_received', amount: 45000.5 });
  });

  it('totals and net profit', () => {
    expect(pnl.totalIncome).toBe(46250.5);
    expect(pnl.totalExpenses).toBe(29400.25);
    expect(pnl.netProfit).toBe(16850.25);
  });
});

describe('balance sheet', () => {
  const base = {
    cashInHand: 50000,
    bank: 20000,
    loansOutstanding: 500000,
    staffAdvances: 5000,
    otherAdvances: 0,
    bankRepledgeLoans: 200000,
    investorCapital: 300000,
    ownerCashIntroduced: 25000,
    vendorPayables: 0,
    auctionSurplusPayable: 0,
    currentYearProfit: 50000,
    memo: { interestReceivable: 12000, repledgedLoans: 250000 },
  };

  it('balances when both sides agree', () => {
    const bs = buildBalanceSheet(base);
    expect(bs.totalAssets).toBe(575000);
    expect(bs.totalLiabilities).toBe(575000);
    expect(bs.difference).toBe(0);
    expect(bs.balanced).toBe(true);
  });

  it('shows the gap instead of forcing it', () => {
    const bs = buildBalanceSheet({ ...base, cashInHand: 60000.75 });
    expect(bs.difference).toBe(10000.75);
    expect(bs.balanced).toBe(false);
  });

  it('memo lines are not added to the totals', () => {
    const bs = buildBalanceSheet({ ...base, memo: { interestReceivable: 999999, repledgedLoans: 1 } });
    expect(bs.totalAssets).toBe(575000);
    expect(bs.memo.interestReceivable).toBe(999999);
  });
});

describe('totals row', () => {
  it('adds money and keeps gold grams to 3 decimals', () => {
    const t = sumRows(
      [
        { amount: 100.1, grams: 10.125 },
        { amount: 200.2, grams: 5.001 },
      ],
      ['amount', 'grams'] as const
    );
    expect(t.amount).toBe(300.3);
    expect(t.grams).toBe(15.126);
  });
});
