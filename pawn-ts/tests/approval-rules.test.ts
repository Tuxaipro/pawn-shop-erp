import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, approverRolesFor, endOfDayIndia, matchRules } from '../src/modules/approvals/approval-rules.js';

const cashier = { userId: 5, role: 'CASHIER' as const };
const manager = { userId: 6, role: 'BRANCH_MANAGER' as const };
const owner = { userId: 1, role: 'SUPER_ADMIN' as const };

describe('maker-checker rules', () => {
  it('large loans: above ₹2,00,000 only (boundary)', () => {
    expect(matchRules([{ type: 'loan_large', amount: 200000, reason: '' }], DEFAULT_RULES, cashier, 500000)).toHaveLength(0);
    expect(matchRules([{ type: 'loan_large', amount: 200001, reason: '' }], DEFAULT_RULES, cashier, 500000)).toHaveLength(1);
  });

  it('cash over limit uses the shop cash limit', () => {
    expect(matchRules([{ type: 'cash_over_limit', amount: 500000, reason: '' }], DEFAULT_RULES, cashier, 500000)).toHaveLength(0);
    expect(matchRules([{ type: 'cash_over_limit', amount: 500001, reason: '' }], DEFAULT_RULES, cashier, 500000)).toHaveLength(1);
    expect(matchRules([{ type: 'cash_over_limit', amount: 9e9, reason: '' }], DEFAULT_RULES, cashier, 0)).toHaveLength(0);
  });

  it('waivers above ₹500; deletes always', () => {
    const m = matchRules(
      [
        { type: 'interest_waiver', amount: 500, reason: '' },
        { type: 'loan_delete', reason: '' },
      ],
      DEFAULT_RULES,
      cashier,
      500000
    );
    expect(m.map((x) => x.type)).toEqual(['loan_delete']);
  });

  it('someone who could approve it themselves goes straight through', () => {
    expect(matchRules([{ type: 'loan_delete', reason: '' }], DEFAULT_RULES, owner, 500000)).toHaveLength(0);
    expect(matchRules([{ type: 'loan_ltv_override', reason: '' }], DEFAULT_RULES, manager, 500000)).toHaveLength(0);
    // a manager cannot delete without the owner
    expect(matchRules([{ type: 'loan_delete', reason: '' }], DEFAULT_RULES, manager, 500000)).toHaveLength(1);
  });

  it('disabled rules never apply', () => {
    const rules = DEFAULT_RULES.map((r) => (r.type === 'loan_delete' ? { ...r, enabled: false } : r));
    expect(matchRules([{ type: 'loan_delete', reason: '' }], rules, cashier, 0)).toHaveLength(0);
  });

  it('approver must satisfy every triggered rule', () => {
    expect(approverRolesFor(['loan_ltv_override'], DEFAULT_RULES)).toEqual(['SUPER_ADMIN', 'BRANCH_MANAGER']);
    expect(approverRolesFor(['loan_ltv_override', 'loan_large'], DEFAULT_RULES)).toEqual(['SUPER_ADMIN']);
  });

  it('requests expire at the end of the day in India', () => {
    expect(endOfDayIndia(new Date('2026-11-27T10:00:00Z')).toISOString()).toBe('2026-11-27T18:29:59.999Z');
    expect(endOfDayIndia(new Date('2026-11-27T19:00:00Z')).toISOString()).toBe('2026-11-28T18:29:59.999Z');
  });
});

describe('stored approval payloads', async () => {
  const { withoutPins } = await import('../src/modules/approvals/with-approval.js');
  it('never keep a security PIN', () => {
    expect(withoutPins({ securityPin: '1234', input: { securityPin: '1', a: [{ securityPin: 'x', b: 1 }] }, n: null })).toEqual({
      input: { a: [{ b: 1 }] },
      n: null,
    });
  });
});
