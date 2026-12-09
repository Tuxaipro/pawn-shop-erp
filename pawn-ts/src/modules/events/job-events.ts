/**
 * What each background job changed, as live-update entities (see entities.ts).
 * The worker publishes one event per job run per shop (never one per row), and only
 * when the run actually changed something, so open screens refresh once.
 */
export const JOB_ENTITIES = {
  /** WhatsApp send run: rows sent, failed or put back for retry. Quiet-hour deferrals are not worth a refresh. */
  send: (r: { processed: number; deferred: number }) => (r.processed - r.deferred > 0 ? ['notifications'] : []),
  /** Daily reminder / at-risk scans: messages queued. */
  queued: (r: { queued: number }) => (r.queued > 0 ? ['notifications'] : []),
  /** Nightly risk scores: loan list, at-risk list and dashboard strip show them. */
  riskScores: (r: { scored: number }) => (r.scored > 0 ? ['loans', 'dashboard'] : []),
  /** Plan or shop status changed (entitlements sync). */
  plan: (changed: boolean) => (changed ? ['subscription'] : []),
} as const;

/** Entity names that also make API processes drop their cached plan and shop status. */
export const PLAN_ENTITY = 'subscription';

/**
 * Whether a newly pulled entitlements file differs from the stored one (by issue time,
 * plan status or features), so an unchanged 15-minute pull sends nothing.
 */
export function planChanged(
  before: { issuedAt?: string; status?: string; features?: string[]; plan?: string } | null | undefined,
  after: { issuedAt?: string; status?: string; features?: string[]; plan?: string } | null | undefined
) {
  if (!after) return false;
  if (!before) return true;
  return (
    before.issuedAt !== after.issuedAt ||
    before.status !== after.status ||
    before.plan !== after.plan ||
    [...(before.features ?? [])].sort().join(',') !== [...(after.features ?? [])].sort().join(',')
  );
}
