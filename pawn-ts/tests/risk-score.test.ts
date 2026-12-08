import { describe, expect, it } from 'vitest';
import { FOLLOW_UP_MIN_SCORE, riskLevel, scoreLoanRisk, type RiskInput } from '../src/modules/risk/risk-score.js';

const calm: RiskInput = {
  daysOverdue: -30,
  ltvPercent: 55,
  daysSinceLastPayment: 20,
  isRenewal: false,
  pastAuctions: 0,
  closedLoans: 3,
  lateClosures: 0,
};

describe('scoreLoanRisk', () => {
  it('scores a healthy loan 0 with no reasons', () => {
    expect(scoreLoanRisk(calm)).toEqual({ score: 0, level: 'low', reasons: [] });
  });

  it('gives full overdue points at 90 days and half at 45', () => {
    expect(scoreLoanRisk({ ...calm, daysOverdue: 90 }).score).toBe(30);
    expect(scoreLoanRisk({ ...calm, daysOverdue: 200 }).score).toBe(30);
    expect(scoreLoanRisk({ ...calm, daysOverdue: 45 }).score).toBe(15);
  });

  it('ramps loan-to-value points from 65% to 95%', () => {
    expect(scoreLoanRisk({ ...calm, ltvPercent: 65 }).score).toBe(0);
    expect(scoreLoanRisk({ ...calm, ltvPercent: 80 }).score).toBe(13);
    expect(scoreLoanRisk({ ...calm, ltvPercent: 110 }).score).toBe(25);
  });

  it('skips loan-to-value when there is no rate', () => {
    const r = scoreLoanRisk({ ...calm, ltvPercent: null, daysOverdue: 90 });
    expect(r.reasons.map((x) => x.key)).toEqual(['overdue']);
  });

  it('counts the customer history', () => {
    const r = scoreLoanRisk({ ...calm, pastAuctions: 1, closedLoans: 4, lateClosures: 2 });
    expect(r.reasons).toEqual([
      { key: 'past_auction', points: 15, count: 1 },
      { key: 'late_closures', points: 5, count: 2, total: 4 },
    ]);
    expect(r.score).toBe(20);
  });

  it('adds up to 100 at most and is high risk', () => {
    const r = scoreLoanRisk({
      daysOverdue: 120,
      ltvPercent: 100,
      daysSinceLastPayment: 300,
      isRenewal: true,
      pastAuctions: 2,
      closedLoans: 2,
      lateClosures: 2,
    });
    expect(r.score).toBe(100);
    expect(r.level).toBe('high');
    expect(r.reasons[0].key).toBe('overdue');
  });

  it('puts a typical overdue, thin-margin loan on the follow-up list', () => {
    const r = scoreLoanRisk({ ...calm, daysOverdue: 45, ltvPercent: 85, daysSinceLastPayment: 130 });
    expect(r.score).toBeGreaterThanOrEqual(FOLLOW_UP_MIN_SCORE);
    expect(r.level).toBe('medium');
  });

  it('maps scores to levels', () => {
    expect(riskLevel(39)).toBe('low');
    expect(riskLevel(40)).toBe('medium');
    expect(riskLevel(65)).toBe('high');
  });
});
