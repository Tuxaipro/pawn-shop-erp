import { prisma, type TenantTransactionClient } from './prisma.js';
import { AppError } from '../shared/errors.js';
import { missingAccounts, reversalLines, type JournalLine } from './gl-accounts.js';

export type JournalLineInput = JournalLine;
/** The tenant client or a transaction on it. */
type Db = TenantTransactionClient;

export async function postJournalEntry(
  branchId: number,
  entryDate: Date,
  description: string,
  lines: JournalLineInput[],
  reference?: { type: string; id: string },
  userId?: number,
  db: Db = prisma
) {
  const totalDebit = lines.reduce((s, l) => s + (l.debit ?? 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (Math.round(totalDebit * 100) !== Math.round(totalCredit * 100)) {
    throw new AppError(422, 'UNBALANCED_ENTRY', 'Journal entry debits must equal credits');
  }

  const accountCodes = [...new Set(lines.map((l) => l.accountCode))];
  const accounts = await db.glAccount.findMany({
    where: { branchId, code: { in: accountCodes } },
  });
  const accountMap = new Map(accounts.map((a) => [a.code, a.id]));

  for (const code of accountCodes) {
    if (!accountMap.has(code)) {
      throw new AppError(404, 'GL_ACCOUNT_NOT_FOUND', `GL account ${code} not found for branch`);
    }
  }

  return db.journalEntry.create({
    data: {
      branchId,
      entryDate,
      description,
      referenceType: reference?.type,
      referenceId: reference?.id,
      createdBy: userId,
      lines: {
        create: lines.map((l) => ({
          accountId: accountMap.get(l.accountCode)!,
          debit: l.debit ?? 0,
          credit: l.credit ?? 0,
        })),
      },
    },
    include: { lines: { include: { account: true } } },
  });
}

/**
 * Creates the standard accounts a branch is missing (all of them, or only `codes`).
 * Never changes an existing account (a shop may have renamed it). Returns how many were added.
 */
export async function ensureGlAccounts(branchId: number, db: Db = prisma, codes?: string[]) {
  const existing = await db.glAccount.findMany({ where: { branchId }, select: { code: true } });
  const missing = missingAccounts(
    existing.map((a) => a.code),
    codes
  );
  if (missing.length === 0) return 0;
  const res = await db.glAccount.createMany({
    data: missing.map((a) => ({ branchId, ...a })),
    skipDuplicates: true,
  });
  return res.count;
}

/**
 * Posts an entry made by the app itself (not a manual journal): zero lines are dropped and
 * any standard account the branch lacks is created first, so older branches never fail.
 * Pass the transaction to keep the entry together with the business write.
 */
export async function postAppJournal(
  db: Db,
  p: {
    branchId: number;
    date: Date;
    description: string;
    lines: JournalLineInput[];
    ref: { type: string; id: string };
    userId?: number;
  }
) {
  const lines = p.lines.filter((l) => (l.debit ?? 0) !== 0 || (l.credit ?? 0) !== 0);
  if (lines.length === 0) return null;
  await ensureGlAccounts(p.branchId, db, lines.map((l) => l.accountCode));
  return postJournalEntry(p.branchId, p.date, p.description.slice(0, 500), lines, p.ref, p.userId, db);
}

/**
 * Cancels everything posted so far for a reference (e.g. a vendor bill being edited or deleted)
 * with one reversing entry on `date`. Earlier entries stay, so the history is kept.
 */
export async function reverseAppJournal(
  db: Db,
  p: { branchId: number; date: Date; description: string; ref: { type: string; id: string }; userId?: number }
) {
  const posted = await db.journalLine.findMany({
    where: { journalEntry: { branchId: p.branchId, referenceType: p.ref.type, referenceId: p.ref.id } },
    select: { debit: true, credit: true, account: { select: { code: true } } },
  });
  const lines = reversalLines(
    posted.map((l) => ({ accountCode: l.account.code, debit: Number(l.debit), credit: Number(l.credit) }))
  );
  if (lines.length === 0) return null;
  return postJournalEntry(p.branchId, p.date, p.description.slice(0, 500), lines, p.ref, p.userId, db);
}

/** Same as postAppJournal outside a transaction, but a failure is only logged: the books never undo a saved business action. */
export async function tryPostAppJournal(p: Parameters<typeof postAppJournal>[1]) {
  try {
    return await postAppJournal(prisma, p);
  } catch (e) {
    console.warn(`[gl] ${p.ref.type} ${p.ref.id} not posted:`, (e as Error).message);
    return null;
  }
}

export async function getTrialBalance(branchId: number, asOf: Date) {
  const lines = await prisma.journalLine.findMany({
    where: {
      journalEntry: { branchId, entryDate: { lte: asOf } },
    },
    include: { account: true },
  });

  const balances = new Map<
    number,
    { code: string; nameEn: string; nameTa: string; debit: number; credit: number }
  >();

  for (const line of lines) {
    const cur = balances.get(line.accountId) ?? {
      code: line.account.code,
      nameEn: line.account.nameEn,
      nameTa: line.account.nameTa,
      debit: 0,
      credit: 0,
    };
    cur.debit += Number(line.debit);
    cur.credit += Number(line.credit);
    balances.set(line.accountId, cur);
  }

  return [...balances.values()].map((b) => ({
    ...b,
    balance: b.debit - b.credit,
  }));
}
