/**
 * Which data a successful write changes, keyed by the first path segment after /api/v1.
 * The shop app maps these names to its react-query keys (pawn-erp/src/lib/liveUpdates.ts).
 * Over-reporting is cheap: the app only refetches queries that are on screen.
 */
export const ROUTE_ENTITIES: Record<string, string[]> = {
  loans: ['loans', 'payments', 'customers', 'vault', 'accounts', 'dashboard'],
  renewals: ['loans', 'payments', 'vault', 'accounts', 'dashboard'],
  interest: ['loans', 'payments', 'accounts', 'dashboard'],
  customers: ['customers', 'loans'],
  vault: ['vault', 'loans'],
  approvals: ['approvals', 'loans', 'payments', 'dashboard'],
  upi: ['upi', 'loans', 'payments', 'accounts', 'dashboard'],
  accounts: ['accounts', 'dashboard'],
  auctions: ['auctions', 'loans', 'vault', 'accounts', 'dashboard'],
  repledges: ['repledges', 'loans', 'accounts', 'dashboard'],
  inventory: ['inventory'],
  investments: ['investments', 'accounts'],
  'pay-advances': ['pay-advances', 'accounts'],
  gl: ['gl', 'accounts'],
  masters: ['masters'],
  commodities: ['masters'],
  rates: ['rates', 'dashboard'],
  settings: ['settings'],
  branches: ['branches', 'settings'],
  notifications: ['notifications'],
  imports: ['imports', 'customers', 'loans'],
  gst: ['gst'],
  registers: ['registers'],
  dashboard: ['dashboard', 'notifications'],
};

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Entities changed by a request, or [] when it changes nothing worth announcing. */
export function entitiesForRequest(method: string, url: string): string[] {
  if (!MUTATING.has(method.toUpperCase())) return [];
  const path = url.split('?')[0]!.replace(/^\/api\/v1(?=\/|$)/, '');
  const segment = path.split('/').filter(Boolean)[0] ?? '';
  return ROUTE_ENTITIES[segment] ?? [];
}

const toId = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
};

/** Branch a write belongs to: the user's own branch, else ?branchId= or body.branchId, else the whole shop. */
export function branchForRequest(
  userBranchId: number | null | undefined,
  query: unknown,
  body: unknown
): number | null {
  return (
    toId(userBranchId) ??
    toId((query as { branchId?: unknown } | undefined)?.branchId) ??
    toId((body as { branchId?: unknown } | undefined)?.branchId) ??
    null
  );
}
