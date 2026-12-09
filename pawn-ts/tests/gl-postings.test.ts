import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GL_ACCOUNTS,
  GL,
  bankBorrowingLines,
  bankInterestLines,
  bankPrincipalLines,
  cashAdjustmentLines,
  missingAccounts,
  openingBorrowingAmount,
  openingBorrowingLines,
  openingEquityLines,
  renewalFeeLines,
  reversalLines,
  vendorTxnLines,
  type JournalLine,
} from '../src/lib/gl-accounts.js';
import { expectedDrawerCash, type DrawerFlows } from '../src/modules/accounts/cash-book.js';
import { cashPaymentProblem } from '../src/modules/vendors/vendor-ledger.js';
import {
  buildBalanceSheet,
  dayBefore,
  openingEquityApplies,
  priorProfitRange,
  repledgeBankEffect,
  repledgeOwedAt,
} from '../src/modules/reports/year-end.calc.js';

const totals = (lines: JournalLine[]) => ({
  dr: lines.reduce((s, l) => s + (l.debit ?? 0), 0),
  cr: lines.reduce((s, l) => s + (l.credit ?? 0), 0),
});

describe('chart of accounts', () => {
  it('has unique codes, including the new ones', () => {
    const codes = DEFAULT_GL_ACCOUNTS.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of ['2110', '2200', '4300', '5100', '5900']) expect(codes).toContain(c);
  });

  it('lists only missing accounts, optionally limited to some codes', () => {
    const have = DEFAULT_GL_ACCOUNTS.map((a) => a.code).filter((c) => c !== GL.VENDORS_PAYABLE && c !== GL.CASH_OVER_SHORT);
    expect(missingAccounts(have).map((a) => a.code)).toEqual([GL.VENDORS_PAYABLE, GL.CASH_OVER_SHORT]);
    expect(missingAccounts(have, [GL.CASH_OVER_SHORT, GL.CASH]).map((a) => a.code)).toEqual([GL.CASH_OVER_SHORT]);
    expect(missingAccounts(DEFAULT_GL_ACCOUNTS.map((a) => a.code))).toEqual([]);
  });
});

describe('posting lines', () => {
  it('renewal fee: Dr cash, Cr renewal fee income', () => {
    expect(renewalFeeLines(150)).toEqual([
      { accountCode: '1000', debit: 150 },
      { accountCode: '4300', credit: 150 },
    ]);
  });

  it('vendor bill and payments', () => {
    expect(vendorTxnLines('bill', 999.999, 'cash')).toEqual([
      { accountCode: '5100', debit: 1000 },
      { accountCode: '2110', credit: 1000 },
    ]);
    expect(vendorTxnLines('payment', 500, 'cash')[1]).toEqual({ accountCode: '1000', credit: 500 });
    expect(vendorTxnLines('payment', 500, 'bank')[1]).toEqual({ accountCode: '1010', credit: 500 });
    // UPI counts as bank.
    expect(vendorTxnLines('payment', 500, 'upi')).toEqual([
      { accountCode: '2110', debit: 500 },
      { accountCode: '1010', credit: 500 },
    ]);
  });

  it('cash adjustments by sign', () => {
    expect(cashAdjustmentLines(200)).toEqual([
      { accountCode: '1000', debit: 200 },
      { accountCode: '5900', credit: 200 },
    ]);
    expect(cashAdjustmentLines(-75.5)).toEqual([
      { accountCode: '5900', debit: 75.5 },
      { accountCode: '1000', credit: 75.5 },
    ]);
  });

  it('bank borrowing and principal repaid', () => {
    expect(bankBorrowingLines(100000)).toEqual([
      { accountCode: '1010', debit: 100000 },
      { accountCode: '2200', credit: 100000 },
    ]);
    expect(bankPrincipalLines(40000, 'cash')).toEqual([
      { accountCode: '2200', debit: 40000 },
      { accountCode: '1000', credit: 40000 },
    ]);
    expect(bankPrincipalLines(40000, 'bank')[1]).toEqual({ accountCode: '1010', credit: 40000 });
  });

  it('every builder balances', () => {
    for (const lines of [
      renewalFeeLines(12.345),
      vendorTxnLines('bill', 10, 'cash'),
      vendorTxnLines('payment', 10, 'upi'),
      cashAdjustmentLines(-3),
      bankBorrowingLines(7),
      bankPrincipalLines(7, 'bank'),
    ]) {
      const t = totals(lines);
      expect(t.dr).toBeCloseTo(t.cr, 2);
    }
  });
});

describe('reversalLines', () => {
  it('cancels the net of everything posted for a reference', () => {
    const posted = [
      { accountCode: '5100', debit: 1000, credit: 0 },
      { accountCode: '2110', debit: 0, credit: 1000 },
    ];
    expect(reversalLines(posted)).toEqual([
      { accountCode: '5100', credit: 1000 },
      { accountCode: '2110', debit: 1000 },
    ]);
  });

  it('after an edit, reverses only the latest net', () => {
    const posted = [
      // first posting 1000, reversed, then posted again as 1200
      { accountCode: '5100', debit: 1000, credit: 0 },
      { accountCode: '2110', debit: 0, credit: 1000 },
      { accountCode: '5100', debit: 0, credit: 1000 },
      { accountCode: '2110', debit: 1000, credit: 0 },
      { accountCode: '5100', debit: 1200, credit: 0 },
      { accountCode: '2110', debit: 0, credit: 1200 },
    ];
    expect(reversalLines(posted)).toEqual([
      { accountCode: '5100', credit: 1200 },
      { accountCode: '2110', debit: 1200 },
    ]);
  });

  it('is empty when nothing (or a net zero) was posted', () => {
    expect(reversalLines([])).toEqual([]);
    expect(
      reversalLines([
        { accountCode: '1000', debit: 5, credit: 0 },
        { accountCode: '1000', debit: 0, credit: 5 },
      ])
    ).toEqual([]);
  });
});

describe('cash book: principal repaid to the bank in cash', () => {
  const flows: DrawerFlows = {
    opening: 100000,
    income: 0,
    topUp: 0,
    collections: 0,
    transfersIn: 0,
    expense: 1500, // cash interest paid to the bank (expense entry)
    pettyCash: 0,
    disbursements: 0,
    transfersOut: 0,
    shopBankDeposits: 0,
    vaultFromSafe: 0,
    vaultToSafe: 0,
    adjustments: 0,
    vendorCashPayments: 0,
  };

  it('takes the principal out of the drawer once, interest stays in expense', () => {
    expect(expectedDrawerCash(flows)).toBe(98500);
    expect(expectedDrawerCash({ ...flows, bankLoanCashRepayments: 40000 })).toBe(58500);
  });
});

describe('vendor cash payment check', () => {
  it('allows up to the drawer cash and refuses more', () => {
    expect(cashPaymentProblem(5000, 5000)).toBeNull();
    expect(cashPaymentProblem(5000.01, 5000)).toMatch(/more than the drawer/);
    expect(cashPaymentProblem(1, -200)).toMatch(/more than the drawer/);
  });
});

describe('opening equity on the balance sheet', () => {
  it('prior-year profit runs from the as-of date to the day before the year starts', () => {
    expect(dayBefore('2026-04-01')).toBe('2026-03-31');
    expect(dayBefore('2024-03-01')).toBe('2024-02-29');
    expect(priorProfitRange('2024-10-15', '2026-04-01')).toEqual({ from: '2024-10-15', to: '2026-03-31' });
    expect(priorProfitRange('2026-04-01', '2026-04-01')).toBeNull();
    expect(priorProfitRange('2026-06-01', '2026-04-01')).toBeNull();
  });

  it('applies only on or after the as-of date', () => {
    expect(openingEquityApplies('2026-04-01', '2026-04-01')).toBe(true);
    expect(openingEquityApplies('2026-05-01', '2026-04-30')).toBe(false);
  });

  const base = {
    cashInHand: 50000,
    bank: 20000,
    loansOutstanding: 500000,
    staffAdvances: 0,
    otherAdvances: 0,
    bankRepledgeLoans: 0,
    investorCapital: 0,
    ownerCashIntroduced: 0,
    vendorPayables: 0,
    auctionSurplusPayable: 0,
    currentYearProfit: 70000,
    memo: { interestReceivable: 0, repledgedLoans: 0 },
  };

  it('closes the difference when the figures are complete', () => {
    expect(buildBalanceSheet(base).difference).toBe(500000);
    const bs = buildBalanceSheet({ ...base, openingCapital: 400000, retainedEarnings: 100000 });
    expect(bs.liabilities.map((l) => l.key)).toContain('opening_capital');
    expect(bs.liabilities.map((l) => l.key)).toContain('retained_earnings');
    expect(bs.difference).toBe(0);
    expect(bs.balanced).toBe(true);
  });

  it('adds no lines when nothing was entered', () => {
    const keys = buildBalanceSheet(base).liabilities.map((l) => l.key);
    expect(keys).not.toContain('opening_capital');
    expect(keys).not.toContain('retained_earnings');
  });
});

describe('opening entries and bank interest', () => {
  it('bank interest: Dr 5000, Cr cash or bank', () => {
    expect(bankInterestLines(120, 'cash')).toEqual([
      { accountCode: '5000', debit: 120 },
      { accountCode: '1000', credit: 120 },
    ]);
    expect(bankInterestLines(120, 'bank')[1]).toEqual({ accountCode: '1010', credit: 120 });
  });

  it('old re-pledge opening entry: Dr 3900, Cr 2200 (never Dr bank)', () => {
    expect(openingBorrowingLines(50000)).toEqual([
      { accountCode: '3900', debit: 50000 },
      { accountCode: '2200', credit: 50000 },
    ]);
    // Principal already repaid since postings began is added back so 2200 ends at the balance.
    expect(openingBorrowingAmount(30000, 20000)).toBe(50000);
    expect(openingBorrowingAmount(-5, 0)).toBe(0);
  });

  it('opening capital and earlier profit, including a past loss', () => {
    expect(openingEquityLines(400000, 100000)).toEqual([
      { accountCode: '3900', debit: 500000 },
      { accountCode: '3000', credit: 400000 },
      { accountCode: '3100', credit: 100000 },
    ]);
    const loss = openingEquityLines(400000, -50000);
    expect(loss).toEqual([
      { accountCode: '3900', debit: 350000 },
      { accountCode: '3000', credit: 400000 },
      { accountCode: '3100', debit: 50000 },
    ]);
    const t = totals(loss);
    expect(t.dr).toBe(t.cr);
    expect(openingEquityLines(0, 0)).toEqual([]);
  });

  it('new equity accounts are in the chart', () => {
    const codes = DEFAULT_GL_ACCOUNTS.map((a) => a.code);
    expect(codes).toContain('3100');
    expect(codes).toContain('3900');
  });
});

describe('re-pledge loans on the balance sheet', () => {
  const batch = {
    amount: 100000,
    currentBalance: 40000,
    closedOn: null,
    repayments: [{ date: '2026-06-10', principal: 35000 }],
    legacyReleases: [{ date: '2026-05-01', amount: 25000 }],
  };

  it('uses the live balance for today', () => {
    expect(repledgeOwedAt(batch, '2026-12-09', true)).toBe(40000);
  });

  it('rebuilds an earlier date from principal repaid by then', () => {
    expect(repledgeOwedAt(batch, '2026-04-30', false)).toBe(100000);
    expect(repledgeOwedAt(batch, '2026-05-31', false)).toBe(75000);
    expect(repledgeOwedAt(batch, '2026-06-30', false)).toBe(40000);
  });

  it('is zero once closed or settled by that date', () => {
    expect(repledgeOwedAt({ ...batch, closedOn: '2026-07-01' }, '2026-07-01', false)).toBe(0);
    const single = { amount: 20000, currentBalance: 0, closedOn: '2026-08-01', repayments: [], legacyReleases: [] };
    expect(repledgeOwedAt(single, '2026-07-31', false)).toBe(20000);
    expect(repledgeOwedAt(single, '2026-08-01', false)).toBe(0);
  });

  it('bank figure: + money received, - bank-mode repayments only', () => {
    expect(
      repledgeBankEffect(
        [100000, 20000],
        [
          { paymentMode: 'bank', principal: 30000, interest: 1200 },
          { paymentMode: 'cash', principal: 5000, interest: 100 },
        ]
      )
    ).toBe(88800);
  });
});
