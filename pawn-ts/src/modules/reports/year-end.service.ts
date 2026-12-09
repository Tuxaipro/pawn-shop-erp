import { prisma } from '../../lib/prisma.js';
import { buildLoanInterestCalc, dec } from '../../lib/loan-helper.js';
import { formatDateOnly, parseDateOnly } from '../../lib/loan-dates.js';
import {
  asAtDate,
  buildBalanceSheet,
  buildProfitAndLoss,
  classifyExpense,
  fyRange,
  fyStartYearOf,
  monthRange,
  openingEquityApplies,
  outstandingPrincipal,
  priorProfitRange,
  repledgeBankEffect,
  repledgeOwedAt,
  round2,
  settlementInterest,
  sumRows,
  todayIst,
} from './year-end.calc.js';

/*
 * Year-end and branch-wise reports.
 *
 * Source: the operational tables (loans, part payments, closures, auctions, the income and
 * expense book, vendors). The GL only receives auction, investment, UPI and manual journals,
 * so loans, interest and day-to-day expenses never reach it and it cannot give a full P&L.
 * Interest is counted when received (cash basis).
 */

const SOURCE_NOTE_KEY = 'annual.source_note';

const ACTIVITY_KEYS = [
  'newLoanCount',
  'newLoanAmount',
  'advanceInterest',
  'renewalFees',
  'closedCount',
  'renewedCount',
  'auctionedCount',
  'partPaymentAmount',
  'partPaymentInterest',
  'settlementCollected',
  'settlementInterest',
  'auctionInterest',
  'auctionCharges',
  'auctionDeficit',
  'otherIncome',
  'expenseStaff',
  'expenseRent',
  'expenseBankInterest',
  'expenseOther',
  'pettyCash',
  'vendorBills',
] as const;
type Activity = Record<(typeof ACTIVITY_KEYS)[number], number>;

const SNAPSHOT_KEYS = [
  'openLoanCount',
  'loansOutstanding',
  'overdueCount',
  'goldWeight',
  'interestReceivable',
  'drawerCash',
  'safeCash',
  'bank',
  'repledgedLoans',
  'bankRepledgeLoans',
  'investorCapital',
  'ownerCashIntroduced',
  'staffAdvances',
  'otherAdvances',
  'vendorPayables',
  'auctionSurplusPayable',
] as const;
type Snapshot = Record<(typeof SNAPSHOT_KEYS)[number], number>;

const zeroActivity = (): Activity => Object.fromEntries(ACTIVITY_KEYS.map((k) => [k, 0])) as Activity;
const zeroSnapshot = (): Snapshot => Object.fromEntries(SNAPSHOT_KEYS.map((k) => [k, 0])) as Snapshot;

/** Midnight in India of the day after a date: upper bound for timestamp columns. */
function istEndOf(date: string) {
  const d = parseDateOnly(date);
  return new Date(d.getTime() + 86_400_000 - 330 * 60_000);
}

function initMap<T>(branchIds: number[], make: () => T) {
  return new Map(branchIds.map((id) => [id, make()]));
}

/** Money and counts moving in a period, per branch. */
async function periodActivity(branchIds: number[], from: string, to: string) {
  const out = initMap(branchIds, zeroActivity);
  const range = { gte: parseDateOnly(from), lte: parseDateOnly(to) };

  const [newLoans, settled, partPays, book, vendorBills, bankInterest] = await Promise.all([
    prisma.loan.groupBy({
      by: ['branchId'],
      where: { branchId: { in: branchIds }, loanDate: range },
      _count: { _all: true },
      _sum: { loanAmount: true, advanceInterestAmount: true, renewalFee: true },
    }),
    prisma.loan.findMany({
      where: { branchId: { in: branchIds }, isSettled: { in: [1, 2] }, loanSettledDate: range },
      select: {
        branchId: true,
        isSettled: true,
        loanAmount: true,
        settledAmount: true,
        topUpDetails: { orderBy: { createdAt: 'desc' }, take: 1, select: { totPayAmt: true } },
        partPayments: { select: { principalPart: true } },
        auctionNotice: {
          select: { status: true, interestOwed: true, penaltyAmount: true, auctionCharges: true, deficitAmount: true },
        },
      },
    }),
    Promise.all(
      branchIds.map(async (branchId) => ({
        branchId,
        agg: await prisma.loanPartPayment.aggregate({
          where: { payDate: range, loan: { branchId } },
          _sum: { amount: true, interestPart: true },
        }),
      }))
    ),
    prisma.incomeExpense.findMany({
      where: { branchId: { in: branchIds }, entryDate: range, category: { in: [1, 2, 3] } },
      select: { branchId: true, category: true, amount: true, description: true },
    }),
    prisma.vendorTransaction.groupBy({
      by: ['branchId'],
      where: { branchId: { in: branchIds }, kind: 'bill', txnDate: range },
      _sum: { amount: true },
    }),
    // Bank interest paid from the bank account is not in the expense book (cash interest is).
    prisma.bankLoanRepayment.groupBy({
      by: ['branchId'],
      where: { branchId: { in: branchIds }, paymentMode: 'bank', repaymentDate: range },
      _sum: { interest: true },
    }),
  ]);

  for (const r of newLoans) {
    const a = out.get(r.branchId);
    if (!a) continue;
    a.newLoanCount += r._count._all;
    a.newLoanAmount += dec(r._sum.loanAmount ?? 0);
    a.advanceInterest += dec(r._sum.advanceInterestAmount ?? 0);
    a.renewalFees += dec(r._sum.renewalFee ?? 0);
  }

  for (const l of settled) {
    const a = out.get(l.branchId);
    if (!a) continue;
    const auction = l.auctionNotice?.status === 'completed' ? l.auctionNotice : null;
    if (auction) {
      // Sold at auction: interest and penalty owed were recovered from the sale; a shortfall is a loss.
      a.auctionedCount += 1;
      a.auctionInterest += dec(auction.interestOwed ?? 0) + dec(auction.penaltyAmount);
      a.auctionCharges += dec(auction.auctionCharges);
      a.auctionDeficit += dec(auction.deficitAmount ?? 0);
      continue;
    }
    if (l.isSettled === 2) a.renewedCount += 1;
    else a.closedCount += 1;
    // Same amount the cash book takes: the bill total if one was made, else the amount entered.
    const collected = l.topUpDetails[0] ? dec(l.topUpDetails[0].totPayAmt) : dec(l.settledAmount);
    const principalRepaid = l.partPayments.reduce((s, p) => s + dec(p.principalPart), 0);
    a.settlementCollected += collected;
    a.settlementInterest += settlementInterest(collected, dec(l.loanAmount), principalRepaid);
  }

  for (const { branchId, agg } of partPays) {
    const a = out.get(branchId)!;
    a.partPaymentAmount += dec(agg._sum.amount ?? 0);
    a.partPaymentInterest += dec(agg._sum.interestPart ?? 0);
  }

  for (const e of book) {
    const a = out.get(e.branchId);
    if (!a) continue;
    const amt = dec(e.amount);
    if (e.category === 1) a.otherIncome += amt;
    else if (e.category === 3) a.pettyCash += amt;
    else {
      const head = classifyExpense(e.description);
      if (head === 'staff') a.expenseStaff += amt;
      else if (head === 'rent') a.expenseRent += amt;
      else if (head === 'bank_interest') a.expenseBankInterest += amt;
      else a.expenseOther += amt;
    }
  }

  for (const r of vendorBills) {
    const a = out.get(r.branchId);
    if (a) a.vendorBills += dec(r._sum.amount ?? 0);
  }
  for (const r of bankInterest) {
    const a = out.get(r.branchId);
    if (a) a.expenseBankInterest += dec(r._sum.interest ?? 0);
  }

  for (const a of out.values()) for (const k of ACTIVITY_KEYS) a[k] = round2(a[k]);
  return out;
}

/** Balances at the end of a day, per branch. withAccrual adds interest receivable (slower). */
async function snapshotAt(branchIds: number[], date: string, opts: { withAccrual?: boolean } = {}) {
  const out = initMap(branchIds, zeroSnapshot);
  const D = parseDateOnly(date);
  const isCurrent = date >= todayIst();
  const lte = { lte: D };

  const [openLoans, drawers, vault, shopDeposits, upi, vendorPayments, batches, repledged, invTxns, advances, vendors, surplus, topUps] =
    await Promise.all([
      prisma.loan.findMany({
        where: {
          branchId: { in: branchIds },
          loanDate: lte,
          OR: [{ isSettled: 0 }, { loanSettledDate: { gt: D } }],
        },
        select: {
          branchId: true,
          loanAmount: true,
          interest: true,
          loanDate: true,
          renewalDate: true,
          interestMethod: true,
          penalRatePerMonth: true,
          advanceInterestAmount: true,
          netWeightGold: true,
          partPayments: {
            where: { payDate: lte },
            select: { amount: true, payDate: true, principalPart: true, interestPart: true },
          },
        },
      }),
      Promise.all(
        branchIds.map((branchId) =>
          prisma.dailyCashBalance.findFirst({
            where: { branchId, balanceDate: lte },
            orderBy: { balanceDate: 'desc' },
          })
        )
      ),
      prisma.vaultCashMovement.groupBy({
        by: ['branchId', 'direction'],
        where: { branchId: { in: branchIds }, movementDate: lte },
        _sum: { amount: true },
      }),
      prisma.cashShopDeposit.groupBy({
        by: ['branchId'],
        where: { branchId: { in: branchIds }, depositDate: lte },
        _sum: { amount: true },
      }),
      prisma.paymentIntent.groupBy({
        by: ['branchId'],
        where: { branchId: { in: branchIds }, status: 'confirmed', confirmedAt: { lt: istEndOf(date) } },
        _sum: { amount: true },
      }),
      prisma.vendorTransaction.groupBy({
        by: ['branchId'],
        where: { branchId: { in: branchIds }, kind: 'payment', paymentMode: { in: ['bank', 'upi'] }, txnDate: lte },
        _sum: { amount: true },
      }),
      prisma.bankPledgeBatch.findMany({
        where: { branchId: { in: branchIds }, pledgeDate: lte },
        select: {
          id: true,
          branchId: true,
          amount: true,
          balance: true,
          status: true,
          closedDate: true,
          deposits: { select: { releasedAmount: true, closingDate: true, isBankSettled: true } },
        },
      }),
      prisma.bankDeposit.findMany({
        where: {
          loan: { branchId: { in: branchIds } },
          depositDate: lte,
          OR: [{ isBankSettled: false }, { closingDate: { gt: D } }],
        },
        select: { depositAmount: true, loan: { select: { branchId: true } } },
      }),
      prisma.investmentTransaction.findMany({
        where: { investment: { branchId: { in: branchIds } }, txnDate: lte },
        select: { txnType: true, amount: true, investment: { select: { branchId: true } } },
      }),
      prisma.payAdvance.findMany({
        where: { branchId: { in: branchIds }, advanceDate: lte },
        select: {
          branchId: true,
          advanceType: true,
          amount: true,
          recoveries: { where: { recoveryDate: lte }, select: { amount: true } },
        },
      }),
      prisma.vendor.findMany({
        where: { branchId: { in: branchIds } },
        select: {
          branchId: true,
          openingBalance: true,
          transactions: { where: { txnDate: lte }, select: { kind: true, amount: true } },
        },
      }),
      prisma.auctionNotice.findMany({
        where: { loan: { branchId: { in: branchIds } }, status: 'completed', surplusRefund: { gt: 0 } },
        select: {
          surplusRefund: true,
          refundStatus: true,
          refundPaidOn: true,
          completedOn: true,
          loan: { select: { branchId: true } },
        },
      }),
      prisma.incomeExpense.groupBy({
        by: ['branchId'],
        where: { branchId: { in: branchIds }, category: 4, entryDate: lte },
        _sum: { amount: true },
      }),
    ]);

  for (const l of openLoans) {
    const s = out.get(l.branchId);
    if (!s) continue;
    const principalRepaid = l.partPayments.reduce((x, p) => x + dec(p.principalPart), 0);
    s.openLoanCount += 1;
    s.loansOutstanding += outstandingPrincipal(dec(l.loanAmount), principalRepaid);
    s.goldWeight += dec(l.netWeightGold);
    if (l.renewalDate < D) s.overdueCount += 1;
    if (opts.withAccrual) {
      const calc = buildLoanInterestCalc(l, D);
      if (calc) {
        const paid = l.partPayments.reduce((x, p) => x + dec(p.interestPart), 0);
        s.interestReceivable += Math.max(0, calc.interestAmount + calc.penalInterest - calc.advanceInterestCredit - paid);
      }
    }
  }

  branchIds.forEach((branchId, i) => {
    const row = drawers[i];
    if (!row) return;
    // Counted cash if the day was counted, else the book closing, else the opening of that day.
    const v = row.physicalCount ?? row.closingBalance ?? row.openingBalance;
    out.get(branchId)!.drawerCash = dec(v);
  });

  for (const r of vault) {
    const s = out.get(r.branchId);
    if (!s) continue;
    const amt = dec(r._sum.amount ?? 0);
    s.safeCash += r.direction === 'to_vault' ? amt : -amt;
  }

  for (const r of shopDeposits) {
    const s = out.get(r.branchId);
    if (s) s.bank += dec(r._sum.amount ?? 0);
  }
  for (const r of upi) {
    const s = out.get(r.branchId);
    if (s) s.bank += dec(r._sum.amount ?? 0);
  }
  for (const r of vendorPayments) {
    const s = out.get(r.branchId);
    if (s) s.bank -= dec(r._sum.amount ?? 0);
  }

  // Re-pledge loans: single pledges outside a batch, and every repayment split so far.
  const [singles, repayments] = await Promise.all([
    prisma.bankDeposit.findMany({
      where: { batchId: null, loan: { branchId: { in: branchIds } }, depositDate: lte },
      select: { id: true, depositAmount: true, isBankSettled: true, closingDate: true, loan: { select: { branchId: true } } },
    }),
    prisma.bankLoanRepayment.findMany({
      where: { branchId: { in: branchIds }, repaymentDate: lte },
      select: { branchId: true, batchId: true, depositId: true, principal: true, interest: true, paymentMode: true, repaymentDate: true },
    }),
  ]);
  const repaymentRows = repayments.map((r) => ({
    branchId: r.branchId,
    batchId: r.batchId,
    depositId: r.depositId,
    date: formatDateOnly(r.repaymentDate),
    principal: dec(r.principal),
    interest: dec(r.interest),
    paymentMode: r.paymentMode,
  }));

  for (const b of batches) {
    const s = out.get(b.branchId);
    if (!s) continue;
    const own = repaymentRows.filter((r) => r.batchId === b.id);
    const splitDates = new Set(own.map((r) => r.date));
    s.bankRepledgeLoans += repledgeOwedAt(
      {
        amount: dec(b.amount),
        currentBalance: b.status === 'open' ? dec(b.balance) : 0,
        closedOn: b.closedDate ? formatDateOnly(b.closedDate) : null,
        repayments: own,
        // Releases from before repayments were split: their whole released amount counts.
        legacyReleases: b.deposits
          .filter((d) => d.isBankSettled && d.closingDate && !splitDates.has(formatDateOnly(d.closingDate)))
          .map((d) => ({ date: formatDateOnly(d.closingDate!), amount: dec(d.releasedAmount) })),
      },
      date,
      isCurrent
    );
    s.bank += repledgeBankEffect([dec(b.amount)], []);
  }

  for (const d of singles) {
    const s = out.get(d.loan.branchId);
    if (!s) continue;
    s.bankRepledgeLoans += repledgeOwedAt(
      {
        amount: dec(d.depositAmount),
        currentBalance: d.isBankSettled ? 0 : dec(d.depositAmount),
        closedOn: d.isBankSettled && d.closingDate ? formatDateOnly(d.closingDate) : null,
        repayments: repaymentRows.filter((r) => r.batchId == null && r.depositId === d.id),
        legacyReleases: [],
      },
      date,
      isCurrent
    );
    s.bank += repledgeBankEffect([dec(d.depositAmount)], []);
  }

  // Repayments made from the bank account (principal and interest) lower the bank figure.
  for (const r of repaymentRows) {
    const s = out.get(r.branchId);
    if (s) s.bank += repledgeBankEffect([], [r]);
  }

  for (const d of repledged) {
    const s = out.get(d.loan.branchId);
    if (s) s.repledgedLoans += dec(d.depositAmount);
  }

  for (const t of invTxns) {
    const s = out.get(t.investment.branchId);
    if (!s) continue;
    if (t.txnType === 'deposit') s.investorCapital += dec(t.amount);
    else if (t.txnType === 'withdrawal') s.investorCapital -= dec(t.amount);
  }

  for (const a of advances) {
    const s = out.get(a.branchId);
    if (!s) continue;
    const left = Math.max(0, dec(a.amount) - a.recoveries.reduce((x, r) => x + dec(r.amount), 0));
    if (a.advanceType === 'employee') s.staffAdvances += left;
    else s.otherAdvances += left;
  }

  for (const v of vendors) {
    const s = out.get(v.branchId);
    if (!s) continue;
    let owed = dec(v.openingBalance);
    for (const t of v.transactions) owed += t.kind === 'bill' ? dec(t.amount) : -dec(t.amount);
    s.vendorPayables += owed;
  }

  const dayEnd = istEndOf(date);
  for (const a of surplus) {
    const s = out.get(a.loan.branchId);
    if (!s || !a.completedOn || a.completedOn >= dayEnd) continue;
    const stillOwed = a.refundStatus === 'pending' || (a.refundPaidOn != null && a.refundPaidOn >= dayEnd);
    if (stillOwed) s.auctionSurplusPayable += dec(a.surplusRefund ?? 0);
  }

  for (const r of topUps) {
    const s = out.get(r.branchId);
    if (s) s.ownerCashIntroduced += dec(r._sum.amount ?? 0);
  }

  for (const s of out.values()) {
    for (const k of SNAPSHOT_KEYS) s[k] = k === 'goldWeight' ? Math.round(s[k] * 1000) / 1000 : round2(s[k]);
  }
  return out;
}

const totalActivity = (m: Map<number, Activity>) => sumRows([...m.values()], ACTIVITY_KEYS) as Activity;
const totalSnapshot = (m: Map<number, Snapshot>) => sumRows([...m.values()], SNAPSHOT_KEYS) as Snapshot;

function pnlFrom(a: Activity) {
  return buildProfitAndLoss({
    advanceInterest: a.advanceInterest,
    partPaymentInterest: a.partPaymentInterest,
    settlementInterest: a.settlementInterest,
    auctionInterest: a.auctionInterest,
    renewalFees: a.renewalFees,
    auctionCharges: a.auctionCharges,
    otherIncome: a.otherIncome,
    expenses: { staff: a.expenseStaff, rent: a.expenseRent, bank_interest: a.expenseBankInterest, other: a.expenseOther },
    pettyCash: a.pettyCash,
    vendorBills: a.vendorBills,
    auctionDeficit: a.auctionDeficit,
  });
}

interface OpeningEquityTotals {
  openingCapital: number;
  retainedEarnings: number;
  /** Every branch in the report has opening figures that apply on the balance sheet date */
  complete: boolean;
}

/**
 * Opening capital and earlier years' profit for the branches (entered per branch in
 * Settings → Opening capital). Earlier years' profit = the entered figure plus the profit
 * the app recorded from the as-of date up to the start of this financial year.
 */
async function openingEquityFor(branchIds: number[], fyFrom: string, asAt: string): Promise<OpeningEquityTotals> {
  const rows = await prisma.openingEquity.findMany({ where: { branchId: { in: branchIds } } });
  let openingCapital = 0;
  let retainedEarnings = 0;
  const byRange = new Map<string, { from: string; to: string; branchIds: number[] }>();
  let applied = 0;
  for (const r of rows) {
    const asOf = formatDateOnly(r.asOfDate);
    if (!openingEquityApplies(asOf, asAt)) continue;
    applied++;
    openingCapital += dec(r.openingCapital);
    retainedEarnings += dec(r.retainedEarnings);
    const range = priorProfitRange(asOf, fyFrom);
    if (range) {
      const key = `${range.from}|${range.to}`;
      const g = byRange.get(key) ?? { ...range, branchIds: [] };
      g.branchIds.push(r.branchId);
      byRange.set(key, g);
    }
  }
  for (const g of byRange.values()) {
    retainedEarnings += pnlFrom(totalActivity(await periodActivity(g.branchIds, g.from, g.to))).netProfit;
  }
  return {
    openingCapital: round2(openingCapital),
    retainedEarnings: round2(retainedEarnings),
    complete: branchIds.length > 0 && applied === branchIds.length,
  };
}

function balanceSheetFrom(s: Snapshot, currentYearProfit: number, equity?: OpeningEquityTotals) {
  const bs = buildBalanceSheet({
    openingCapital: equity?.openingCapital,
    retainedEarnings: equity?.retainedEarnings,
    cashInHand: s.drawerCash + s.safeCash,
    bank: s.bank,
    loansOutstanding: s.loansOutstanding,
    staffAdvances: s.staffAdvances,
    otherAdvances: s.otherAdvances,
    bankRepledgeLoans: s.bankRepledgeLoans,
    investorCapital: s.investorCapital,
    ownerCashIntroduced: s.ownerCashIntroduced,
    vendorPayables: s.vendorPayables,
    auctionSurplusPayable: s.auctionSurplusPayable,
    currentYearProfit,
    memo: { interestReceivable: s.interestReceivable, repledgedLoans: s.repledgedLoans },
  });
  // Without opening figures the difference is expected; with them it is unexplained.
  return { ...bs, openingEquityComplete: equity?.complete ?? false };
}

function header(startYear: number, branchIds: number[], allBranches: boolean) {
  const fy = fyRange(startYear);
  return {
    fy: fy.label,
    fyStartYear: startYear,
    fromDate: fy.from,
    toDate: fy.to,
    asAt: asAtDate(fy.to, todayIst()),
    branchIds,
    allBranches,
    source: 'operational' as const,
    noteKey: SOURCE_NOTE_KEY,
  };
}

export function defaultFyStartYear() {
  return fyStartYearOf(todayIst());
}

export function currentMonth() {
  return todayIst().slice(0, 7);
}

export async function profitAndLoss(startYear: number, branchIds: number[], allBranches = false) {
  const h = header(startYear, branchIds, allBranches);
  const activity = totalActivity(await periodActivity(branchIds, h.fromDate, h.toDate));
  return { ...h, ...pnlFrom(activity) };
}

export async function balanceSheet(startYear: number, branchIds: number[], allBranches = false) {
  const h = header(startYear, branchIds, allBranches);
  const [activity, snap, equity] = await Promise.all([
    periodActivity(branchIds, h.fromDate, h.asAt),
    snapshotAt(branchIds, h.asAt, { withAccrual: true }),
    openingEquityFor(branchIds, h.fromDate, h.asAt),
  ]);
  const pnl = pnlFrom(totalActivity(activity));
  return { ...h, ...balanceSheetFrom(totalSnapshot(snap), pnl.netProfit, equity) };
}

async function gstCollected(branchIds: number[], from: string, to: string) {
  const agg = await prisma.taxInvoice.aggregate({
    where: {
      branchId: { in: branchIds },
      status: 'issued',
      invoiceDate: { gte: parseDateOnly(from), lte: parseDateOnly(to) },
    },
    _sum: { cgst: true, sgst: true, igst: true },
  });
  return round2(dec(agg._sum.cgst ?? 0) + dec(agg._sum.sgst ?? 0) + dec(agg._sum.igst ?? 0));
}

/** Year totals with the P&L and balance sheet, for one screen. */
export async function annualPack(startYear: number, branchIds: number[], allBranches = false) {
  const h = header(startYear, branchIds, allBranches);
  const [activityMap, snapMap, gst, equity] = await Promise.all([
    periodActivity(branchIds, h.fromDate, h.toDate),
    snapshotAt(branchIds, h.asAt, { withAccrual: true }),
    gstCollected(branchIds, h.fromDate, h.toDate),
    openingEquityFor(branchIds, h.fromDate, h.asAt),
  ]);
  const a = totalActivity(activityMap);
  const s = totalSnapshot(snapMap);
  const pnl = pnlFrom(a);
  return {
    ...h,
    totals: {
      loansGivenCount: a.newLoanCount,
      loansGivenAmount: a.newLoanAmount,
      closedCount: a.closedCount,
      renewedCount: a.renewedCount,
      auctionedCount: a.auctionedCount,
      interestEarned: pnl.income[0].amount,
      collections: round2(a.partPaymentAmount + a.settlementCollected),
      gstCollected: gst,
      closingGoldWeight: s.goldWeight,
      closingLoanCount: s.openLoanCount,
      closingOutstanding: s.loansOutstanding,
      netProfit: pnl.netProfit,
    },
    profitLoss: pnl,
    balanceSheet: balanceSheetFrom(s, pnl.netProfit, equity),
  };
}

const BRANCH_ROW_KEYS = [
  'newLoanCount',
  'newLoanAmount',
  'closedCount',
  'renewedCount',
  'collections',
  'interestEarned',
  'outstanding',
  'overdueCount',
  'goldWeight',
  'cashClosing',
] as const;

/** One row per branch for a month, with a totals row. */
export async function branchMonthly(month: string, branchIds: number[]) {
  const m = monthRange(month);
  const asAt = asAtDate(m.to, todayIst());
  const [activity, snap, branches] = await Promise.all([
    periodActivity(branchIds, m.from, m.to),
    snapshotAt(branchIds, asAt),
    prisma.branch.findMany({ where: { id: { in: branchIds } }, select: { id: true, code: true, name: true }, orderBy: { id: 'asc' } }),
  ]);
  const rows = branches.map((b) => {
    const a = activity.get(b.id)!;
    const s = snap.get(b.id)!;
    return {
      branchId: b.id,
      branchCode: b.code,
      branchName: b.name,
      newLoanCount: a.newLoanCount,
      newLoanAmount: a.newLoanAmount,
      closedCount: a.closedCount + a.auctionedCount,
      renewedCount: a.renewedCount,
      collections: round2(a.partPaymentAmount + a.settlementCollected),
      interestEarned: round2(a.advanceInterest + a.partPaymentInterest + a.settlementInterest + a.auctionInterest),
      outstanding: s.loansOutstanding,
      overdueCount: s.overdueCount,
      goldWeight: s.goldWeight,
      cashClosing: round2(s.drawerCash + s.safeCash),
    };
  });
  return {
    month,
    fromDate: m.from,
    toDate: m.to,
    asAt,
    rows,
    totals: sumRows(rows, BRANCH_ROW_KEYS),
  };
}
