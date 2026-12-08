/**
 * Customer statement of account: every money event across a customer's loans, in date order.
 * Pure (no database) so it can be unit tested; customer.statement.service.ts loads the rows.
 *
 * Debit = the shop gave money (or the customer owes more). Credit = the customer paid.
 * Balance = principal still outstanding across all the customer's loans after the event.
 */
import { computeLoanInterest } from '../../lib/interest-engine.js';
import { formatDateOnly, parseDateOnly, todayInIndia } from '../../lib/loan-dates.js';

export type StatementEventType =
  | 'loan_given'
  | 'renewal_new'
  | 'advance_interest'
  | 'renewal_fee'
  | 'part_payment'
  | 'closure'
  | 'renewal_close'
  | 'auction_sale'
  | 'auction_refund'
  | 'auction_refund_pending'
  | 'auction_deficit';

export interface StatementLoanInput {
  id: number;
  invoiceNo: number;
  loanDate: Date;
  renewalDate: Date;
  loanAmount: number;
  interestRate: number;
  interestMethod: string;
  penalRatePerMonth: number;
  advanceInterestAmount: number;
  renewalFee: number;
  /** 0 open, 1 closed (or auctioned), 2 renewed */
  isSettled: number;
  settledAmount: number;
  loanSettledDate: Date | null;
  settlementMode: string;
  /** Comma list of earlier loan ids in the renewal chain; the last one is the loan this renewed */
  oldLoanId: string;
  partPayments: Array<{
    id: number;
    payDate: Date;
    amount: number;
    principalPart: number;
    interestPart: number;
    paymentMode: string;
  }>;
  /** loan_top_up_details rows: closeAmt > 0 on close, topupAmt > 0 on renewal */
  topUps: Array<{ topupAmt: number; closeAmt: number; interestDisAmt: number; totPayAmt: number; createdAt: Date }>;
  auction: {
    status: string;
    saleAmount: number | null;
    interestOwed: number | null;
    surplusRefund: number | null;
    deficitAmount: number | null;
    refundStatus: string | null;
    refundPaidOn: Date | null;
    completedOn: Date | null;
  } | null;
}

export interface StatementEvent {
  date: string;
  type: StatementEventType;
  loanId: number;
  invoiceNo: number;
  debit: number;
  credit: number;
  principalPart: number;
  interestPart: number;
  /** cash | upi when known */
  mode: string | null;
  /** Receipt no. of the linked loan (renewal) */
  linkedInvoiceNo: number | null;
  /** Interest waived (closure/renewal) or pending refund amount */
  amount: number | null;
  /** Principal outstanding on this loan after the event */
  loanBalance: number;
  /** Principal outstanding on all the customer's loans after the event */
  balance: number;
}

export interface OpenLoanSummary {
  loanId: number;
  invoiceNo: number;
  loanDate: string;
  dueDate: string;
  principal: number;
  interestDue: number;
  payableToday: number;
}

export interface StatementTotals {
  /** New money lent: fresh loans plus the extra amount given on renewals */
  borrowed: number;
  /** Money the customer paid (principal + interest + fees), not counting principal rolled into a renewal */
  repaid: number;
  principalRepaid: number;
  interestPaid: number;
  fees: number;
  /** Surplus refunds paid back after auction */
  refunded: number;
  totalDebit: number;
  totalCredit: number;
}

export interface CustomerStatement {
  from: string;
  to: string;
  asOf: string;
  openingBalance: number;
  closingBalance: number;
  events: StatementEvent[];
  totals: StatementTotals;
  openLoans: OpenLoanSummary[];
}

/** Order of events on the same day: an old loan closes before its renewal opens, money out before payments. */
const RANK: Record<StatementEventType, number> = {
  renewal_close: 0,
  loan_given: 1,
  renewal_new: 1,
  advance_interest: 2,
  renewal_fee: 3,
  part_payment: 4,
  closure: 5,
  auction_sale: 6,
  auction_deficit: 7,
  auction_refund_pending: 8,
  auction_refund: 9,
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Calendar date in India for a timestamp column. */
function istDate(d: Date): string {
  return todayInIndia(d);
}

type Draft = Omit<StatementEvent, 'loanBalance' | 'balance'> & { seq: number; rolled: number; topUp: number };

function draft(
  loan: StatementLoanInput,
  date: string,
  type: StatementEventType,
  seq: number,
  v: Partial<Pick<Draft, 'debit' | 'credit' | 'principalPart' | 'interestPart' | 'mode' | 'linkedInvoiceNo' | 'amount'>> = {}
): Draft {
  return {
    date,
    type,
    loanId: loan.id,
    invoiceNo: loan.invoiceNo,
    debit: v.debit ?? 0,
    credit: v.credit ?? 0,
    principalPart: v.principalPart ?? 0,
    interestPart: v.interestPart ?? 0,
    mode: v.mode ?? null,
    linkedInvoiceNo: v.linkedInvoiceNo ?? null,
    amount: v.amount ?? null,
    seq,
    rolled: 0,
    topUp: 0,
  };
}

/** Principal a part payment took off the loan. Old imported rows have no split: treat them as principal. */
function paymentPrincipal(p: StatementLoanInput['partPayments'][number]) {
  if (p.principalPart === 0 && p.interestPart === 0) return p.amount;
  return p.principalPart;
}

function latest<T extends { createdAt: Date }>(rows: T[]): T | undefined {
  return [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
}

export function buildCustomerStatement(
  loans: StatementLoanInput[],
  opts: { from?: string; to?: string; asOf?: string } = {}
): CustomerStatement {
  const asOf = opts.asOf ?? todayInIndia();
  const to = opts.to ?? asOf;
  const byId = new Map(loans.map((l) => [l.id, l]));
  const firstLoan = loans.map((l) => formatDateOnly(l.loanDate)).sort()[0];
  const from = opts.from ?? firstLoan ?? to;

  // 1. Build each loan's events in order, tracking its own principal balance.
  const drafts: Draft[] = [];
  const balanceAt = new Map<Draft, number>();
  const closingPrincipal = new Map<number, number>();

  for (const loan of loans) {
    const loanDate = formatDateOnly(loan.loanDate);
    const list: Draft[] = [];
    const prevId = loan.oldLoanId.split(',').map((s) => s.trim()).filter(Boolean).pop();
    const prev = prevId ? byId.get(Number(prevId)) : undefined;

    list.push(
      draft(loan, loanDate, prevId ? 'renewal_new' : 'loan_given', 0, {
        debit: loan.loanAmount,
        linkedInvoiceNo: prev?.invoiceNo ?? null,
      })
    );
    if (loan.advanceInterestAmount > 0) {
      list.push(draft(loan, loanDate, 'advance_interest', 0, { credit: loan.advanceInterestAmount, interestPart: loan.advanceInterestAmount }));
    }
    if (loan.renewalFee > 0) {
      list.push(draft(loan, loanDate, 'renewal_fee', 0, { credit: loan.renewalFee }));
    }
    for (const p of loan.partPayments) {
      const principal = paymentPrincipal(p);
      list.push(
        draft(loan, formatDateOnly(p.payDate), 'part_payment', p.id, {
          credit: p.amount,
          principalPart: principal,
          interestPart: r2(p.amount - principal),
          mode: p.paymentMode,
        })
      );
    }

    // Walk the loan's own events so closing rows know the balance before them.
    list.sort((a, b) => a.date.localeCompare(b.date) || RANK[a.type] - RANK[b.type] || a.seq - b.seq);
    let bal = 0;
    for (const d of list) {
      if (d.type === 'loan_given' || d.type === 'renewal_new') bal += d.debit;
      bal = r2(bal - d.principalPart);
      balanceAt.set(d, bal);
    }

    const settled = loan.loanSettledDate ? formatDateOnly(loan.loanSettledDate) : null;
    const auction = loan.auction?.status === 'completed' ? loan.auction : null;

    if (loan.isSettled === 2) {
      // Renewed: the old loan is paid off from the renewal; principal carried over is "rolled".
      const top = latest(loan.topUps.filter((t) => t.topupAmt > 0));
      const payoff = top && top.totPayAmt > 0 ? top.totPayAmt : loan.settledAmount;
      const next = loans.find((l) => l.oldLoanId.split(',').map((s) => s.trim()).pop() === String(loan.id));
      const d = draft(loan, settled ?? (next ? formatDateOnly(next.loanDate) : loanDate), 'renewal_close', 0, {
        credit: payoff,
        principalPart: bal,
        interestPart: r2(Math.max(0, payoff - bal)),
        linkedInvoiceNo: next?.invoiceNo ?? null,
        amount: top?.interestDisAmt ? top.interestDisAmt : null,
      });
      if (next) {
        d.rolled = Math.min(bal, next.loanAmount);
        closingPrincipal.set(next.id, bal);
      }
      balanceAt.set(d, 0);
      list.push(d);
      bal = 0;
    } else if (loan.isSettled === 1 && auction) {
      const date = settled ?? (auction.completedOn ? istDate(auction.completedOn) : loanDate);
      const sale = auction.saleAmount ?? loan.settledAmount;
      const principalPart = Math.min(bal, sale);
      const interestPart = Math.min(Math.max(0, sale - principalPart), auction.interestOwed ?? 0);
      const s = draft(loan, date, 'auction_sale', 0, { credit: sale, principalPart, interestPart: r2(interestPart) });
      balanceAt.set(s, 0);
      list.push(s);
      if ((auction.deficitAmount ?? 0) > 0) {
        const def = draft(loan, date, 'auction_deficit', 0, { debit: auction.deficitAmount! });
        balanceAt.set(def, 0);
        list.push(def);
      }
      const surplus = auction.surplusRefund ?? 0;
      if (surplus > 0) {
        const paid = auction.refundStatus === 'paid';
        const ref = paid
          ? draft(loan, auction.refundPaidOn ? istDate(auction.refundPaidOn) : date, 'auction_refund', 0, { debit: surplus })
          : draft(loan, date, 'auction_refund_pending', 0, { amount: surplus });
        balanceAt.set(ref, 0);
        list.push(ref);
      }
      bal = 0;
    } else if (loan.isSettled === 1) {
      const top = latest(loan.topUps.filter((t) => t.closeAmt > 0));
      const paid = loan.settledAmount;
      const principalPart = Math.min(bal, paid);
      const d = draft(loan, settled ?? (top ? istDate(top.createdAt) : loanDate), 'closure', 0, {
        credit: paid,
        principalPart,
        interestPart: r2(Math.max(0, paid - principalPart)),
        mode: loan.settlementMode,
        amount: top?.interestDisAmt ? top.interestDisAmt : null,
      });
      balanceAt.set(d, 0);
      list.push(d);
      bal = 0;
    }

    drafts.push(...list);
  }

  // Extra money given on a renewal (new amount above the principal carried over) counts as borrowed.
  for (const d of drafts) {
    if (d.type === 'renewal_new') {
      const carried = closingPrincipal.get(d.loanId) ?? 0;
      d.topUp = Math.max(0, d.debit - carried);
    }
  }

  // 2. Merge all loans by date and keep a running total across loans.
  drafts.sort(
    (a, b) => a.date.localeCompare(b.date) || RANK[a.type] - RANK[b.type] || a.loanId - b.loanId || a.seq - b.seq
  );

  const loanBal = new Map<number, number>();
  const total = () => r2([...loanBal.values()].reduce((s, v) => s + v, 0));
  let openingBalance = 0;
  const events: StatementEvent[] = [];
  const totals: StatementTotals = {
    borrowed: 0,
    repaid: 0,
    principalRepaid: 0,
    interestPaid: 0,
    fees: 0,
    refunded: 0,
    totalDebit: 0,
    totalCredit: 0,
  };

  for (const d of drafts) {
    if (d.date > to) continue;
    loanBal.set(d.loanId, balanceAt.get(d) ?? 0);
    const balance = total();
    if (d.date < from) {
      openingBalance = balance;
      continue;
    }
    const { seq: _seq, rolled, topUp, ...ev } = d;
    events.push({ ...ev, loanBalance: balanceAt.get(d) ?? 0, balance });

    totals.totalDebit += d.debit;
    totals.totalCredit += d.credit;
    if (d.type === 'loan_given') totals.borrowed += d.debit;
    if (d.type === 'renewal_new') totals.borrowed += topUp;
    if (d.type === 'renewal_fee') totals.fees += d.credit;
    if (d.type === 'auction_refund') totals.refunded += d.debit;
    totals.principalRepaid += d.principalPart - rolled;
    totals.interestPaid += d.interestPart;
    totals.repaid += d.credit - rolled;
  }
  for (const k of Object.keys(totals) as (keyof StatementTotals)[]) totals[k] = r2(totals[k]);

  // 3. Open loans today: principal left and interest due now (same engine as closing a loan).
  const asOfDate = parseDateOnly(asOf);
  const openLoans: OpenLoanSummary[] = loans
    .filter((l) => l.isSettled === 0)
    .map((l) => {
      const own = drafts.filter((d) => d.loanId === l.id);
      const principal = own.length ? balanceAt.get(own[own.length - 1]) ?? l.loanAmount : l.loanAmount;
      const calc = computeLoanInterest(
        {
          loanAmount: l.loanAmount,
          ratePerMonth: l.interestRate,
          loanDate: l.loanDate,
          method: l.interestMethod === 'reducing' ? 'reducing' : 'flat',
          maturityDate: l.renewalDate,
          penalRatePerMonth: l.penalRatePerMonth,
          advanceInterestAmount: l.advanceInterestAmount,
          partPayments: l.partPayments.map((p) => ({ amount: p.amount, payDate: p.payDate })),
        },
        asOfDate
      );
      const interestPaid = l.partPayments.reduce((s, p) => s + p.interestPart, 0);
      const interestDue = calc
        ? Math.max(0, calc.interestAmount + calc.penalInterest - calc.advanceInterestCredit - interestPaid)
        : 0;
      return {
        loanId: l.id,
        invoiceNo: l.invoiceNo,
        loanDate: formatDateOnly(l.loanDate),
        dueDate: formatDateOnly(l.renewalDate),
        principal,
        interestDue: r2(interestDue),
        payableToday: calc ? calc.netPayable : principal,
      };
    })
    .sort((a, b) => a.loanDate.localeCompare(b.loanDate) || a.invoiceNo - b.invoiceNo);

  const closingBalance = events.length ? events[events.length - 1].balance : openingBalance;
  return { from, to, asOf, openingBalance, closingBalance, events, totals, openLoans };
}
