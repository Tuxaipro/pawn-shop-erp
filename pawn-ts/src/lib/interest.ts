import { prisma } from './prisma.js';
import { currentTenantId, requireTenantId } from './tenant-context.js';

export type CommodityCode = 'gold' | 'silver';
export type CustomerTypeCode = 'general' | 'other';

interface CommodityIds {
  gold?: number;
  silver?: number;
}

/** Gold/Silver category ids differ per shop, so they are cached per tenant. */
const commodityIdCache = new Map<number, CommodityIds>();

export function commodityCodeFromNameEn(nameEn: string): CommodityCode {
  return nameEn.trim().toLowerCase() === 'silver' ? 'silver' : 'gold';
}

/** Load the current shop's Gold/Silver category ids (called per request and after master edits). */
export async function refreshCommodityIdCache() {
  const tenantId = requireTenantId();
  const rows = await prisma.commodityMainCategory.findMany({
    where: { isDeleted: false, status: true },
    select: { id: true, nameEn: true },
    orderBy: { id: 'asc' },
  });
  const ids: CommodityIds = {};
  for (const row of rows) {
    const code = commodityCodeFromNameEn(row.nameEn);
    if (ids[code] == null) ids[code] = row.id;
  }
  commodityIdCache.set(tenantId, ids);
}

/** Loads the cache for the current shop once; cheap after the first request. */
export async function ensureCommodityIdCache() {
  if (!commodityIdCache.has(requireTenantId())) await refreshCommodityIdCache();
}

function cachedIds(): CommodityIds {
  const tenantId = currentTenantId();
  return (tenantId != null && commodityIdCache.get(tenantId)) || {};
}

export function commodityToId(code: CommodityCode): number {
  const cached = cachedIds()[code];
  if (cached != null) return cached;
  return code === 'gold' ? 1 : 2;
}

export function commodityFromId(id: number): CommodityCode {
  const ids = cachedIds();
  if (ids.silver === id) return 'silver';
  if (ids.gold === id) return 'gold';
  return id === 2 ? 'silver' : 'gold';
}

export function commodityLabel(id: number): string {
  return commodityFromId(id) === 'silver' ? 'Silver' : 'Gold';
}

export async function getInterestRate(
  loanAmount: number,
  commodityType: CommodityCode,
  loanCustomerType: CustomerTypeCode,
  branchId: number
) {
  const commodityTypeId = commodityToId(commodityType);
  const amount = BigInt(Math.floor(loanAmount));

  let slab = await prisma.taxDeclaration.findFirst({
    where: {
      branchId,
      commodityTypeId,
      minAmount: { lte: amount },
      maxAmount: { gte: amount },
    },
  });

  if (!slab) {
    slab = await prisma.taxDeclaration.findFirst({
      where: { branchId, commodityTypeId },
      orderBy: { maxAmount: 'desc' },
    });
  }

  if (!slab) {
    return { interestRate: 0, slab: null, scheme: { method: 'flat' as const, advanceInterestMonths: 0, penalRatePerMonth: 0 } };
  }

  const interestRate =
    loanCustomerType === 'other'
      ? Number(slab.taxPercentageOtherShop)
      : Number(slab.taxPercentageGenCus);

  return {
    interestRate,
    slab: {
      minAmount: Number(slab.minAmount),
      maxAmount: Number(slab.maxAmount),
    },
    scheme: {
      method: (slab.interestMethod === 'reducing' ? 'reducing' : 'flat') as 'flat' | 'reducing',
      advanceInterestMonths: slab.advanceInterestMonths,
      penalRatePerMonth: Number(slab.penalRatePerMonth),
    },
  };
}

export { calculateInterestAmount, calculateInterestMonths, calculatePartPaymentRemaining } from './interest-engine.js';
