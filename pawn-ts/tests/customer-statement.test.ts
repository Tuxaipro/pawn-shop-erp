import { describe, expect, it } from 'vitest';
import { buildCustomerStatement, type StatementLoanInput } from '../src/modules/customers/customer.statement.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function loan(p: Partial<StatementLoanInput> & { id: number; invoiceNo: number; loanDate: string; loanAmount: number }): StatementLoanInput {
  const { loanDate, ...rest } = p;
  return {
    renewalDate: d('2027-12-31'),
    interestRate: 2,
    interestMethod: 'flat',
    penalRatePerMonth: 0,
    advanceInterestAmount: 0,
    renewalFee: 0,
    isSettled: 0,
    settledAmount: 0,
    loanSettledDate: null,
    settlementMode: 'cash',
    oldLoanId: '',
    partPayments: [],
    topUps: [],
    auction: null,
    ...rest,
    loanDate: d(loanDate),
  };
}

describe('buildCustomerStatement', () => {
  it('lists a loan, advance interest and a split part payment with running principal', () => {
    const s = buildCustomerStatement(
      [
        loan({
          id: 1,
          invoiceNo: 101,
          loanDate: '2026-01-10',
          loanAmount: 50000,
          advanceInterestAmount: 1000,
          partPayments: [
            { id: 1, payDate: d('2026-03-10'), amount: 12000, principalPart: 10000, interestPart: 2000, paymentMode: 'upi' },
          ],
        }),
      ],
      { asOf: '2026-04-10' }
    );
    expect(s.events.map((e) => e.type)).toEqual(['loan_given', 'advance_interest', 'part_payment']);
    expect(s.events[0]).toMatchObject({ debit: 50000, balance: 50000 });
    expect(s.events[1]).toMatchObject({ credit: 1000, interestPart: 1000, balance: 50000 });
    expect(s.events[2]).toMatchObject({ credit: 12000, principalPart: 10000, interestPart: 2000, mode: 'upi', balance: 40000 });
    expect(s.totals).toMatchObject({ borrowed: 50000, repaid: 13000, principalRepaid: 10000, interestPaid: 3000 });
    expect(s.closingBalance).toBe(40000);
    expect(s.openLoans).toHaveLength(1);
    expect(s.openLoans[0].principal).toBe(40000);
    // 3 months x 2% x 50000 = 3000, less 1000 advance and 2000 already paid
    expect(s.openLoans[0].interestDue).toBe(0);
  });

  it('closes a loan with interest on top of the principal', () => {
    const s = buildCustomerStatement([
      loan({
        id: 1,
        invoiceNo: 7,
        loanDate: '2026-01-01',
        loanAmount: 20000,
        isSettled: 1,
        settledAmount: 21200,
        loanSettledDate: d('2026-04-01'),
        topUps: [{ topupAmt: 0, closeAmt: 21200, interestDisAmt: 100, totPayAmt: 21200, createdAt: d('2026-04-01') }],
      }),
    ]);
    const close = s.events[1];
    expect(close).toMatchObject({ type: 'closure', credit: 21200, principalPart: 20000, interestPart: 1200, amount: 100, balance: 0 });
    expect(s.openLoans).toHaveLength(0);
  });

  it('rolls a renewal into a new loan and counts only the extra as borrowed', () => {
    const s = buildCustomerStatement([
      loan({
        id: 1,
        invoiceNo: 10,
        loanDate: '2026-01-01',
        loanAmount: 30000,
        isSettled: 2,
        settledAmount: 33600,
        loanSettledDate: d('2027-01-01'),
        topUps: [{ topupAmt: 40000, closeAmt: 0, interestDisAmt: 0, totPayAmt: 33600, createdAt: d('2027-01-01') }],
      }),
      loan({ id: 2, invoiceNo: 11, loanDate: '2027-01-01', loanAmount: 40000, oldLoanId: '1', renewalFee: 200 }),
    ], { asOf: '2027-01-01' });
    expect(s.events.map((e) => e.type)).toEqual(['loan_given', 'renewal_close', 'renewal_new', 'renewal_fee']);
    const [, close, open] = s.events;
    expect(close).toMatchObject({ credit: 33600, principalPart: 30000, interestPart: 3600, linkedInvoiceNo: 11, balance: 0 });
    expect(open).toMatchObject({ debit: 40000, linkedInvoiceNo: 10, balance: 40000 });
    expect(s.totals.borrowed).toBe(40000); // 30000 fresh + 10000 extra on renewal
    expect(s.totals.principalRepaid).toBe(0);
    expect(s.totals.interestPaid).toBe(3600);
    expect(s.totals.fees).toBe(200);
    expect(s.totals.repaid).toBe(3800);
    expect(s.closingBalance).toBe(s.openingBalance + s.totals.borrowed - s.totals.principalRepaid);
  });

  it('records an auction sale, the surplus refund and the pending refund', () => {
    const auctioned = (id: number, refundStatus: string) =>
      loan({
        id,
        invoiceNo: id,
        loanDate: '2025-01-01',
        loanAmount: 10000,
        isSettled: 1,
        settledAmount: 15000,
        loanSettledDate: d('2026-02-01'),
        auction: {
          status: 'completed',
          saleAmount: 15000,
          interestOwed: 2400,
          surplusRefund: 2600,
          deficitAmount: 0,
          refundStatus,
          refundPaidOn: refundStatus === 'paid' ? new Date('2026-02-05T06:00:00Z') : null,
          completedOn: new Date('2026-02-01T06:00:00Z'),
        },
      });
    const s = buildCustomerStatement([auctioned(1, 'paid'), auctioned(2, 'pending')]);
    const sale = s.events.find((e) => e.type === 'auction_sale' && e.loanId === 1)!;
    expect(sale).toMatchObject({ credit: 15000, principalPart: 10000, interestPart: 2400, loanBalance: 0 });
    expect(s.events.find((e) => e.type === 'auction_refund')).toMatchObject({ date: '2026-02-05', debit: 2600 });
    expect(s.events.find((e) => e.type === 'auction_refund_pending')).toMatchObject({ loanId: 2, debit: 0, amount: 2600 });
  });

  it('shows a deficit after auction as owed by the customer', () => {
    const s = buildCustomerStatement([
      loan({
        id: 1,
        invoiceNo: 1,
        loanDate: '2025-01-01',
        loanAmount: 10000,
        isSettled: 1,
        settledAmount: 9000,
        loanSettledDate: d('2026-02-01'),
        auction: {
          status: 'completed',
          saleAmount: 9000,
          interestOwed: 2400,
          surplusRefund: 0,
          deficitAmount: 3400,
          refundStatus: 'none',
          refundPaidOn: null,
          completedOn: d('2026-02-01'),
        },
      }),
    ]);
    expect(s.events.map((e) => e.type)).toEqual(['loan_given', 'auction_sale', 'auction_deficit']);
    expect(s.events[1]).toMatchObject({ credit: 9000, principalPart: 9000, interestPart: 0 });
    expect(s.events[2]).toMatchObject({ debit: 3400, balance: 0 });
  });

  it('carries earlier events into the opening balance and drops events after the range', () => {
    const loans = [
      loan({ id: 1, invoiceNo: 1, loanDate: '2026-01-05', loanAmount: 10000 }),
      loan({
        id: 2,
        invoiceNo: 2,
        loanDate: '2026-02-05',
        loanAmount: 5000,
        partPayments: [
          { id: 1, payDate: d('2026-03-05'), amount: 1000, principalPart: 1000, interestPart: 0, paymentMode: 'cash' },
          { id: 2, payDate: d('2026-05-05'), amount: 1000, principalPart: 1000, interestPart: 0, paymentMode: 'cash' },
        ],
      }),
    ];
    const s = buildCustomerStatement(loans, { from: '2026-02-01', to: '2026-03-31', asOf: '2026-06-01' });
    expect(s.openingBalance).toBe(10000);
    expect(s.events.map((e) => e.balance)).toEqual([15000, 14000]);
    expect(s.closingBalance).toBe(14000);
    expect(s.totals.borrowed).toBe(5000);
  });

  it('treats an old unsplit part payment as principal', () => {
    const s = buildCustomerStatement([
      loan({
        id: 1,
        invoiceNo: 1,
        loanDate: '2026-01-01',
        loanAmount: 10000,
        partPayments: [{ id: 1, payDate: d('2026-02-01'), amount: 3000, principalPart: 0, interestPart: 0, paymentMode: 'cash' }],
      }),
    ]);
    expect(s.events[1]).toMatchObject({ principalPart: 3000, interestPart: 0, balance: 7000 });
  });
});
