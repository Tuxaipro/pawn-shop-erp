import { prisma } from '../../lib/prisma.js';
import { formatDateOnly, parseDateOnly, todayInIndia } from '../../lib/loan-dates.js';
import { dec } from '../../lib/loan-helper.js';
import { AppError } from '../../shared/errors.js';

/** Purity ids are fixed codes: 1 KDM 916, 2 Ordinary, 3 Hallmark (gold), 4 Silver. */
export const GOLD_PURITY_IDS = [1, 2, 3] as const;
export const SILVER_PURITY_ID = 4;

export interface RateEntry {
  purityId: number;
  ratePerGram: number;
}

async function assertPurities(ids: number[]) {
  const found = await prisma.purity.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const known = new Set(found.map((p) => p.id));
  const bad = ids.filter((id) => !known.has(id));
  if (bad.length) throw new AppError(422, 'VALIDATION_ERROR', 'Unknown purity', { purityIds: bad });
}

/** Save the rates for one day (replaces any rate already entered for that day and scope). */
export async function setRates(input: {
  effectiveDate: string;
  branchId: number | null;
  rates: RateEntry[];
  userId?: number;
}) {
  const effectiveDate = parseDateOnly(input.effectiveDate);
  if (input.effectiveDate > todayInIndia()) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Rates cannot be entered for a future date');
  }
  await assertPurities(input.rates.map((r) => r.purityId));

  await prisma.$transaction(async (tx) => {
    for (const r of input.rates) {
      const existing = await tx.metalRate.findFirst({
        where: { branchId: input.branchId, purityId: r.purityId, effectiveDate },
        select: { id: true },
      });
      if (existing) {
        await tx.metalRate.update({
          where: { id: existing.id },
          data: { ratePerGram: r.ratePerGram, createdBy: input.userId ?? null, source: 'manual' },
        });
      } else {
        await tx.metalRate.create({
          data: {
            branchId: input.branchId,
            purityId: r.purityId,
            ratePerGram: r.ratePerGram,
            effectiveDate,
            createdBy: input.userId ?? null,
          },
        });
      }
    }
  });
  return getRatesForDate(input.branchId ?? undefined, input.effectiveDate);
}

/**
 * Rates that apply on a date for a branch: a branch-specific rate wins over the shop-wide
 * one. Only rates entered for that exact date count (rates move daily).
 */
export async function getRatesForDate(branchId: number | undefined, date: string) {
  const effectiveDate = parseDateOnly(date);
  const rows = await prisma.metalRate.findMany({
    where: {
      effectiveDate,
      OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])],
    },
    include: { purity: { select: { nameEng: true, nameTamil: true } } },
  });
  const byPurity = new Map<number, (typeof rows)[number]>();
  for (const r of rows) {
    const current = byPurity.get(r.purityId);
    if (!current || (current.branchId == null && r.branchId != null)) byPurity.set(r.purityId, r);
  }
  const purities = await prisma.purity.findMany({ orderBy: { id: 'asc' } });
  return {
    date,
    rates: purities.map((p) => {
      const r = byPurity.get(p.id);
      return {
        purityId: p.id,
        purityName: p.nameEng,
        purityNameTa: p.nameTamil,
        ratePerGram: r ? dec(r.ratePerGram) : null,
        scope: r ? (r.branchId == null ? 'all' : 'branch') : null,
      };
    }),
    missingPurityIds: purities.filter((p) => !byPurity.has(p.id)).map((p) => p.id),
  };
}

/** purityId -> rate per gram, for valuation. */
export async function getRateMap(branchId: number, date: string): Promise<Map<number, number>> {
  const day = await getRatesForDate(branchId, date);
  const map = new Map<number, number>();
  for (const r of day.rates) if (r.ratePerGram != null) map.set(r.purityId, r.ratePerGram);
  return map;
}

export async function getTodayStatus(branchId: number) {
  const today = todayInIndia();
  const day = await getRatesForDate(branchId, today);
  // Silver only matters to shops that lend on silver; the banner asks for gold first.
  const goldMissing = day.missingPurityIds.filter((id) => (GOLD_PURITY_IDS as readonly number[]).includes(id));
  return { ...day, goldRateMissing: goldMissing.length > 0 };
}

export async function listRateHistory(params: { branchId?: number; from: string; to: string }) {
  const rows = await prisma.metalRate.findMany({
    where: {
      effectiveDate: { gte: parseDateOnly(params.from), lte: parseDateOnly(params.to) },
      ...(params.branchId ? { OR: [{ branchId: null }, { branchId: params.branchId }] } : {}),
    },
    orderBy: [{ effectiveDate: 'desc' }, { purityId: 'asc' }],
    take: 2000,
  });
  return rows.map((r) => ({
    id: r.id,
    effectiveDate: formatDateOnly(r.effectiveDate),
    purityId: r.purityId,
    branchId: r.branchId,
    ratePerGram: dec(r.ratePerGram),
    source: r.source,
  }));
}
