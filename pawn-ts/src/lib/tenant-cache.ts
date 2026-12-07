import { basePrisma } from './prisma.js';

/**
 * Small in-process caches used on every request. Entries expire after a minute so a
 * suspended shop or a new branch is picked up quickly; call the invalidate helpers
 * after changing them in this process.
 */
const TTL_MS = 60_000;

interface Entry<T> {
  value: T;
  at: number;
}

const tenantStatus = new Map<number, Entry<string | null>>();
const tenantBranches = new Map<number, Entry<number[]>>();

export async function getTenantStatus(tenantId: number): Promise<string | null> {
  const hit = tenantStatus.get(tenantId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const row = await basePrisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true } });
  const value = row?.status ?? null;
  tenantStatus.set(tenantId, { value, at: Date.now() });
  return value;
}

/** Branch ids owned by the shop, ascending. */
export async function getTenantBranchIds(tenantId: number): Promise<number[]> {
  const hit = tenantBranches.get(tenantId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const rows = await basePrisma.branch.findMany({
    where: { tenantId },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  const value = rows.map((r) => r.id);
  tenantBranches.set(tenantId, { value, at: Date.now() });
  return value;
}

export function invalidateTenantBranches(tenantId: number) {
  tenantBranches.delete(tenantId);
}

export function invalidateTenantStatus(tenantId: number) {
  tenantStatus.delete(tenantId);
}
