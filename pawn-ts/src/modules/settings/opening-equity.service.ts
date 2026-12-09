import { logAudit } from '../../lib/audit.service.js';
import { openingEquityLines } from '../../lib/gl-accounts.js';
import { postAppJournal, reverseAppJournal } from '../../lib/gl-posting.js';
import { dec } from '../../lib/loan-helper.js';
import { formatDateOnly, parseDateOnly } from '../../lib/loan-dates.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../shared/errors.js';

/*
 * Opening capital and profit kept from earlier years, entered per branch with the date they
 * are as on (usually the day the branch started using the app). The balance sheet adds them
 * on the liabilities side so it can balance. Per branch, not shop-wide, because the balance
 * sheet can be run for one branch or several: a shop-wide figure could not be split.
 * A one-branch shop enters it once.
 *
 * Each save also posts a GL entry dated the as-on date (Dr 3900 Opening balance adjustment,
 * Cr 3000 Owner capital and 3100 Retained earnings); a later save reverses the earlier one first.
 */

export interface OpeningEquityInput {
  asOfDate: string;
  openingCapital: number;
  retainedEarnings: number;
  notes?: string;
}

export async function listOpeningEquity() {
  const [branches, rows] = await Promise.all([
    prisma.branch.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true }, orderBy: { id: 'asc' } }),
    prisma.openingEquity.findMany(),
  ]);
  const byBranch = new Map(rows.map((r) => [r.branchId, r]));
  return branches.map((b) => {
    const r = byBranch.get(b.id);
    return {
      branchId: b.id,
      branchCode: b.code,
      branchName: b.name,
      asOfDate: r ? formatDateOnly(r.asOfDate) : null,
      openingCapital: r ? dec(r.openingCapital) : 0,
      retainedEarnings: r ? dec(r.retainedEarnings) : 0,
      notes: r?.notes ?? '',
      updatedOn: r ? r.updatedOn.toISOString() : null,
    };
  });
}

/**
 * Opening figures saved before saves posted to the GL get their entry once (runDataMigrations,
 * per shop). A branch whose figures already have any opening-equity entry is skipped.
 */
export async function postMissingOpeningEquity() {
  let posted = 0;
  for (const r of await prisma.openingEquity.findMany()) {
    const ref = { type: 'opening_equity', id: String(r.branchId) };
    const has = await prisma.journalEntry.count({ where: { branchId: r.branchId, referenceType: ref.type, referenceId: ref.id } });
    if (has > 0) continue;
    const lines = openingEquityLines(dec(r.openingCapital), dec(r.retainedEarnings));
    if (lines.length === 0) continue;
    await postAppJournal(prisma, {
      branchId: r.branchId,
      date: r.asOfDate,
      description: 'Opening capital and earlier years profit (from settings, saved before GL postings)',
      lines,
      ref,
    });
    posted++;
  }
  return posted;
}

export async function setOpeningEquity(branchId: number, input: OpeningEquityInput, userId: number) {
  const branch = await prisma.branch.findFirst({ where: { id: branchId }, select: { id: true } });
  if (!branch) throw new AppError(404, 'NOT_FOUND', 'Branch not found');
  const before = await prisma.openingEquity.findUnique({ where: { branchId } });
  const data = {
    asOfDate: parseDateOnly(input.asOfDate),
    openingCapital: input.openingCapital,
    retainedEarnings: input.retainedEarnings,
    notes: (input.notes ?? '').trim(),
    updatedBy: userId,
  };
  const ref = { type: 'opening_equity', id: String(branchId) };
  await prisma.$transaction(async (tx) => {
    await tx.openingEquity.upsert({
      where: { branchId },
      create: { branchId, ...data },
      update: data,
    });
    if (before) {
      await reverseAppJournal(tx, {
        branchId,
        date: before.asOfDate,
        description: 'Reversed (changed) opening capital and earlier profit',
        ref,
        userId,
      });
    }
    await postAppJournal(tx, {
      branchId,
      date: data.asOfDate,
      description: 'Opening capital and earlier years profit (from settings)',
      lines: openingEquityLines(input.openingCapital, input.retainedEarnings),
      ref,
      userId,
    });
  });
  await logAudit(userId, 'OPENING_EQUITY_SET', 'opening_equity', String(branchId), {
    branchId,
    before: before
      ? {
          asOfDate: formatDateOnly(before.asOfDate),
          openingCapital: dec(before.openingCapital),
          retainedEarnings: dec(before.retainedEarnings),
        }
      : null,
    after: { asOfDate: input.asOfDate, openingCapital: input.openingCapital, retainedEarnings: input.retainedEarnings },
  });
  return (await listOpeningEquity()).find((r) => r.branchId === branchId);
}
