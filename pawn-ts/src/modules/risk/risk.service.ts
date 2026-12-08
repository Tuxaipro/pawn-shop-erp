import { Prisma } from '@prisma/client';
import { formatDateOnly, parseDateOnly, todayInIndia } from '../../lib/loan-dates.js';
import { buildLoanInterestCalc, dec } from '../../lib/loan-helper.js';
import { prisma } from '../../lib/prisma.js';
import { getRateMap } from '../rates/rate.service.js';
import { scoreLoanRisk } from './risk-score.js';

const DAY = 86_400_000;
/** Auction outcomes that count against the customer next time. */
const AUCTIONED = ['sold', 'completed'];

/**
 * Score every open pledge of the current shop (or of one branch) and store the score on the loan.
 * Runs nightly from the worker; owners can also run it from the dashboard.
 */
export async function refreshRiskScores(opts: { branchId?: number; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  const asOf = parseDateOnly(today);
  const branches = await prisma.branch.findMany({
    where: { isActive: true, ...(opts.branchId ? { id: opts.branchId } : {}) },
    select: { id: true },
  });

  let scored = 0;
  let flagged = 0;
  for (const b of branches) {
    const loans = await prisma.loan.findMany({
      where: { branchId: b.id, isSettled: 0 },
      select: {
        id: true,
        customerId: true,
        loanDate: true,
        renewalDate: true,
        loanAmount: true,
        interest: true,
        interestMethod: true,
        penalRatePerMonth: true,
        advanceInterestAmount: true,
        oldLoanId: true,
        items: { select: { netWeight: true, purityId: true } },
        partPayments: { select: { amount: true, payDate: true } },
      },
    });
    if (loans.length === 0) continue;

    const rates = await getRateMap(b.id, today);
    const history = await customerHistory([...new Set(loans.map((l) => l.customerId))]);

    const updates: Prisma.PrismaPromise<unknown>[] = [];
    for (const loan of loans) {
      let value = 0;
      for (const i of loan.items) {
        const rate = rates.get(i.purityId);
        if (rate == null) {
          value = 0;
          break;
        }
        value += dec(i.netWeight) * rate;
      }
      const owed = buildLoanInterestCalc(loan, asOf)?.netPayable ?? dec(loan.loanAmount);
      const lastPaid = loan.partPayments.reduce((m, p) => (p.payDate > m ? p.payDate : m), loan.loanDate);
      const h = history.get(loan.customerId) ?? { closed: 0, late: 0, auctions: 0 };

      const r = scoreLoanRisk({
        daysOverdue: Math.floor((asOf.getTime() - loan.renewalDate.getTime()) / DAY),
        ltvPercent: value > 0 ? (owed / value) * 100 : null,
        daysSinceLastPayment: Math.floor((asOf.getTime() - lastPaid.getTime()) / DAY),
        isRenewal: loan.oldLoanId.trim() !== '' && loan.oldLoanId.trim() !== '0',
        pastAuctions: h.auctions,
        closedLoans: h.closed,
        lateClosures: h.late,
      });
      if (r.level !== 'low') flagged++;
      updates.push(
        prisma.loan.update({
          where: { id: loan.id },
          data: {
            riskScore: r.score,
            riskLevel: r.level,
            riskReasons: r.reasons as unknown as Prisma.InputJsonValue,
            riskScoredOn: asOf,
          },
          select: { id: true },
        })
      );
    }
    for (let i = 0; i < updates.length; i += 200) await prisma.$transaction(updates.slice(i, i + 200));
    scored += loans.length;
  }
  return { date: today, scored, flagged };
}

/** Each customer's earlier pledges: how many closed, how many closed after the renew-by date, how many auctioned. */
async function customerHistory(customerIds: bigint[]) {
  const map = new Map<bigint, { closed: number; late: number; auctions: number }>();
  if (customerIds.length === 0) return map;
  const past = await prisma.loan.findMany({
    where: { customerId: { in: customerIds }, isSettled: { not: 0 } },
    select: {
      customerId: true,
      renewalDate: true,
      loanSettledDate: true,
      auctionNotice: { select: { status: true } },
    },
  });
  for (const p of past) {
    const h = map.get(p.customerId) ?? { closed: 0, late: 0, auctions: 0 };
    if (p.auctionNotice && AUCTIONED.includes(p.auctionNotice.status)) {
      h.auctions++;
    } else {
      h.closed++;
      if (p.loanSettledDate && p.loanSettledDate > p.renewalDate) h.late++;
    }
    map.set(p.customerId, h);
  }
  return map;
}

export function serializeRisk(l: { riskScore: number | null; riskLevel: string | null; riskReasons: Prisma.JsonValue | null; riskScoredOn: Date | null }) {
  return {
    riskScore: l.riskScore,
    riskLevel: l.riskLevel,
    riskReasons: Array.isArray(l.riskReasons) ? l.riskReasons : [],
    riskScoredOn: l.riskScoredOn ? formatDateOnly(l.riskScoredOn) : null,
  };
}
