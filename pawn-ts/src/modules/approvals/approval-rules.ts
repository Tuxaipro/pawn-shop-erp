import type { AppUserRole } from '../../lib/rbac.js';

/**
 * Maker-checker: which sensitive actions need a second person.
 * An action by someone who could approve it themselves (e.g. the owner) goes straight
 * through; it is still in the audit log. Everyone else's request waits for approval.
 */
export type ApprovalType =
  | 'loan_ltv_override'
  | 'loan_large'
  | 'loan_edit'
  | 'loan_delete'
  | 'interest_waiver'
  | 'auction_sale'
  | 'cash_over_limit'
  | 'vault_release';

export const APPROVAL_TYPES: ApprovalType[] = [
  'loan_ltv_override',
  'loan_large',
  'loan_edit',
  'loan_delete',
  'interest_waiver',
  'auction_sale',
  'cash_over_limit',
  'vault_release',
];

export interface RuleConfig {
  type: ApprovalType;
  /** Applies when the amount is above this; null = always (cash_over_limit: the shop's cash limit). */
  thresholdAmount: number | null;
  approverRoles: AppUserRole[];
  enabled: boolean;
}

const OWNER: AppUserRole[] = ['SUPER_ADMIN'];
const OWNER_OR_MANAGER: AppUserRole[] = ['SUPER_ADMIN', 'BRANCH_MANAGER'];

/** Agreed defaults: owner approves above the cash limit, loans over 2 lakh, waivers over 500 and deletes. */
export const DEFAULT_RULES: RuleConfig[] = [
  { type: 'loan_ltv_override', thresholdAmount: null, approverRoles: OWNER_OR_MANAGER, enabled: true },
  { type: 'loan_large', thresholdAmount: 200000, approverRoles: OWNER, enabled: true },
  { type: 'loan_edit', thresholdAmount: null, approverRoles: OWNER_OR_MANAGER, enabled: true },
  { type: 'loan_delete', thresholdAmount: null, approverRoles: OWNER, enabled: true },
  { type: 'interest_waiver', thresholdAmount: 500, approverRoles: OWNER, enabled: true },
  { type: 'auction_sale', thresholdAmount: null, approverRoles: OWNER_OR_MANAGER, enabled: true },
  { type: 'cash_over_limit', thresholdAmount: null, approverRoles: OWNER, enabled: true },
  // Small shops: the owner allows each gold release (from the WhatsApp alert) instead of a second person on site.
  { type: 'vault_release', thresholdAmount: null, approverRoles: OWNER_OR_MANAGER, enabled: true },
];

export interface ApprovalCheck {
  type: ApprovalType;
  /** Amount compared with the threshold. */
  amount?: number;
  /** Shown to the approver, e.g. "Loan ₹2,50,000 is above ₹2,00,000". */
  reason: string;
}

export interface Actor {
  userId: number;
  role: AppUserRole;
}

/** Context passed to services: `approved` is set only when an approval is being carried out. */
export interface ApprovalCtx {
  actor: Actor;
  approved?: boolean;
}

/** Pure: which checks need approval for this actor under these rules. */
export function matchRules(
  checks: ApprovalCheck[],
  rules: RuleConfig[],
  actor: Actor,
  cashLimit: number
): ApprovalCheck[] {
  const byType = new Map(rules.map((r) => [r.type, r]));
  return checks.filter((c) => {
    const rule = byType.get(c.type);
    if (!rule || !rule.enabled) return false;
    if (rule.approverRoles.includes(actor.role)) return false;
    const threshold = rule.thresholdAmount ?? (c.type === 'cash_over_limit' ? cashLimit : null);
    if (threshold == null) return true;
    if (c.type === 'cash_over_limit' && !(threshold > 0)) return false;
    return (c.amount ?? 0) > threshold;
  });
}

/** Roles allowed to approve a request that triggered all of these rule types. */
export function approverRolesFor(types: ApprovalType[], rules: RuleConfig[]): AppUserRole[] {
  const sets = types.map((t) => rules.find((r) => r.type === t)?.approverRoles ?? OWNER);
  const all: AppUserRole[] = ['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'APPRAISER', 'ACCOUNTANT', 'AUDITOR'];
  return all.filter((role) => sets.every((s) => s.includes(role)));
}

/** End of today in India (pending requests expire at day close). */
export function endOfDayIndia(now: Date = new Date()): Date {
  const ist = new Date(now.getTime() + 330 * 60_000);
  ist.setUTCHours(23, 59, 59, 999);
  return new Date(ist.getTime() - 330 * 60_000);
}
