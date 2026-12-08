/**
 * Follow-up risk score for an open pledge: 0 (no concern) to 100 (likely to default).
 * A plain weighted score so staff can see exactly why a loan is flagged. Pure: no database.
 *
 * Points (maximum 100):
 *   overdue          up to 30   days past the renew-by date (full at 90 days)
 *   ltv              up to 25   amount owed today vs today's metal value (from 65% to 95%)
 *   no_payment       up to 15   days since the last payment, or since the loan date (from 60 to 180 days)
 *   renewed           5         the loan is itself a renewal of an older loan
 *   past_auction     15         the customer has had a pledge go to auction before
 *   late_closures    up to 10   share of the customer's closed loans that were closed after the renew-by date
 */

export type RiskLevel = 'low' | 'medium' | 'high';

export interface RiskReason {
  key: 'overdue' | 'ltv' | 'no_payment' | 'renewed' | 'past_auction' | 'late_closures';
  points: number;
  days?: number;
  percent?: number;
  count?: number;
  total?: number;
}

export interface RiskInput {
  /** Days past the renew-by date (negative or 0 = not yet due) */
  daysOverdue: number;
  /** Amount owed today as % of today's metal value; null when no rate is available */
  ltvPercent: number | null;
  /** Days since the last payment on the loan (or since the loan date if none) */
  daysSinceLastPayment: number;
  isRenewal: boolean;
  /** The customer's earlier pledges that went to auction */
  pastAuctions: number;
  /** The customer's earlier closed (or renewed) pledges, and how many of them were closed late */
  closedLoans: number;
  lateClosures: number;
}

/** A score at or above this is on the dashboard's follow-up list. */
export const FOLLOW_UP_MIN_SCORE = 40;
export const HIGH_RISK_MIN_SCORE = 65;

const ramp = (value: number, from: number, to: number, max: number) =>
  value <= from ? 0 : value >= to ? max : Math.round(((value - from) / (to - from)) * max);

export function riskLevel(score: number): RiskLevel {
  return score >= HIGH_RISK_MIN_SCORE ? 'high' : score >= FOLLOW_UP_MIN_SCORE ? 'medium' : 'low';
}

export function scoreLoanRisk(input: RiskInput): { score: number; level: RiskLevel; reasons: RiskReason[] } {
  const reasons: RiskReason[] = [];
  const add = (r: RiskReason) => {
    if (r.points > 0) reasons.push(r);
  };

  const days = Math.max(0, Math.floor(input.daysOverdue));
  add({ key: 'overdue', points: ramp(days, 0, 90, 30), days });

  if (input.ltvPercent != null && Number.isFinite(input.ltvPercent)) {
    add({ key: 'ltv', points: ramp(input.ltvPercent, 65, 95, 25), percent: Math.round(input.ltvPercent) });
  }

  const quiet = Math.max(0, Math.floor(input.daysSinceLastPayment));
  add({ key: 'no_payment', points: ramp(quiet, 60, 180, 15), days: quiet });

  if (input.isRenewal) add({ key: 'renewed', points: 5 });

  if (input.pastAuctions > 0) add({ key: 'past_auction', points: 15, count: input.pastAuctions });

  if (input.closedLoans > 0 && input.lateClosures > 0) {
    const share = Math.min(1, input.lateClosures / input.closedLoans);
    add({ key: 'late_closures', points: Math.max(1, Math.round(share * 10)), count: input.lateClosures, total: input.closedLoans });
  }

  reasons.sort((a, b) => b.points - a.points);
  const score = Math.min(100, reasons.reduce((s, r) => s + r.points, 0));
  return { score, level: riskLevel(score), reasons };
}
