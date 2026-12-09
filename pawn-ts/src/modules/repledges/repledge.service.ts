import { onLoanEvent as onVaultLoanEvent } from '../vault/vault.service.js';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { dec, getOpenLoanOrThrow } from '../../lib/loan-helper.js';
import { formatDateOnly, parseDateOnly, todayInIndia } from '../../lib/loan-dates.js';
import { postAppJournal } from '../../lib/gl-posting.js';
import { bankBorrowingLines, bankInterestLines, bankPrincipalLines } from '../../lib/gl-accounts.js';
import { assertDayOpen } from '../accounts/accounts.service.js';
import { batchAccruedInterest, daysBetween, releasePrincipal, simpleInterest, splitRepayment } from './bank-interest.js';
import { assertSecurityPin } from '../../lib/security.js';
import { AppError } from '../../shared/errors.js';

/** Bank gold loans usually run 12 months; used when the maturity date is not given. */
const DEFAULT_BANK_TERM_MONTHS = 12;

/** The bank's due date: the date given, else 12 months after the deposit date. */
function maturityFor(depositDate: string, maturityDate?: string): Date {
  if (maturityDate) return parseDateOnly(maturityDate);
  const d = parseDateOnly(depositDate);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + DEFAULT_BANK_TERM_MONTHS, d.getUTCDate()));
}

const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

export async function listBankDeposits(params: {
  branchId: number;
  loanId?: number;
  isSettled?: boolean;
  fromDate?: string;
  toDate?: string;
  search?: string;
  page: number;
  limit: number;
}) {
  const loanWhere: Prisma.LoanWhereInput = { branchId: params.branchId };
  if (params.search?.trim()) {
    const q = params.search.trim();
    const numericId = Number(q);
    const customerOr: Prisma.CustomerWhereInput[] = [
      { name: { contains: q, mode: 'insensitive' } },
      { mobileNo: { contains: q } },
    ];
    if (Number.isInteger(numericId) && numericId > 0) {
      customerOr.push({ customerId: BigInt(numericId) });
    }
    loanWhere.customer = { isDeleted: false, OR: customerOr };
  }

  const where: Prisma.BankDepositWhereInput = { loan: loanWhere };
  if (params.loanId) where.loanId = BigInt(params.loanId);
  if (params.isSettled !== undefined) where.isBankSettled = params.isSettled;
  if (params.fromDate || params.toDate) {
    where.depositDate = {
      ...(params.fromDate ? { gte: parseDateOnly(params.fromDate) } : {}),
      ...(params.toDate ? { lte: parseDateOnly(params.toDate) } : {}),
    };
  }

  const [rows, total] = await Promise.all([
    prisma.bankDeposit.findMany({
      where,
      include: {
        loan: {
          include: {
            customer: { select: { name: true, customerId: true, mobileNo: true } },
          },
        },
        customer: { select: { name: true, customerId: true, mobileNo: true } },
      },
      orderBy: [{ depositDate: 'desc' }, { id: 'desc' }],
      skip: (params.page - 1) * params.limit,
      take: params.limit,
    }),
    prisma.bankDeposit.count({ where }),
  ]);

  return {
    items: rows.map((r) => {
      const customer = r.customer ?? r.loan.customer;
      return {
        id: Number(r.id),
        loanId: Number(r.loanId),
        invoiceNo: Number(r.loan.invoiceNo),
        customerName: customer?.name ?? '',
        customerId: customer ? Number(customer.customerId) : 0,
        mobileNo: customer?.mobileNo ?? '',
        bankName: r.bankName,
        receiptNo: r.receiptNo,
        depositAmount: dec(r.depositAmount),
        depositDate: r.depositDate?.toISOString().slice(0, 10) ?? null,
        maturityDate: iso(r.maturityDate),
        closingDate: r.closingDate?.toISOString().slice(0, 10) ?? null,
        isBankSettled: r.isBankSettled,
        batchId: r.batchId,
        releasedAmount: dec(r.releasedAmount),
      };
    }),
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.ceil(total / params.limit),
    },
  };
}

export async function createBankDeposit(input: {
  loanId: number;
  customerId?: number;
  bankName: string;
  receiptNo?: string;
  depositAmount: number;
  depositDate: string;
  maturityDate?: string;
}, branchId: number, userId = 1) {
  const loan = await getOpenLoanOrThrow(input.loanId, branchId);
  if (loan.isSettled !== 0) {
    throw new AppError(409, 'LOAN_CLOSED', 'Cannot re-pledge a settled loan');
  }

  const open = await prisma.bankDeposit.findFirst({
    where: { loanId: loan.id, isBankSettled: false },
  });
  if (open) {
    throw new AppError(409, 'BANK_DEPOSIT_EXISTS', 'Loan already has an open bank deposit');
  }

  // The deposit and its GL entry (the bank lends against the gold: Dr Bank, Cr Bank
  // borrowings) are saved together; a posting failure undoes the deposit.
  const row = await prisma.$transaction(async (tx) => {
    const r = await tx.bankDeposit.create({
      data: {
        loanId: loan.id,
        customerId: input.customerId ? BigInt(input.customerId) : loan.customerId,
        bankName: input.bankName,
        receiptNo: input.receiptNo ?? '',
        depositAmount: input.depositAmount,
        depositDate: parseDateOnly(input.depositDate),
        maturityDate: maturityFor(input.depositDate, input.maturityDate),
        createdBy: BigInt(userId),
      },
    });
    await postAppJournal(tx, {
      branchId,
      date: r.depositDate ?? parseDateOnly(input.depositDate),
      description: `Bank loan received ${r.bankName}${r.receiptNo ? ` ${r.receiptNo}` : ''}, loan #${loan.invoiceNo}`,
      lines: bankBorrowingLines(dec(r.depositAmount)),
      ref: { type: 'bank_borrowing', id: `deposit-${r.id}` },
      userId,
    });
    return r;
  });

  await onVaultLoanEvent(loan.id, 'to_bank', userId);

  return {
    id: Number(row.id),
    loanId: input.loanId,
    bankName: row.bankName,
    depositAmount: dec(row.depositAmount),
    maturityDate: iso(row.maturityDate),
    isBankSettled: false,
  };
}

/** Interest owed on a single pledge (not in a batch): its deposit at the given yearly rate. */
function singleQuote(row: { depositAmount: Prisma.Decimal; depositDate: Date | null }, closingDate: string, ratePercent: number) {
  const principal = dec(row.depositAmount);
  const from = iso(row.depositDate) ?? closingDate;
  const days = daysBetween(from, closingDate);
  const interest = simpleInterest(principal, ratePercent, days);
  return { principal, ratePercent, interestFrom: from, days, interest, total: round2(principal + interest) };
}

async function findDeposit(id: number, branchId: number) {
  const row = await prisma.bankDeposit.findUnique({
    where: { id: BigInt(id) },
    include: { loan: { select: { branchId: true, invoiceNo: true } } },
  });
  if (!row) throw new AppError(404, 'BANK_DEPOSIT_NOT_FOUND', 'Bank deposit not found');
  if (row.loan.branchId !== branchId) {
    throw new AppError(403, 'BRANCH_FORBIDDEN', 'Deposit does not belong to the selected branch');
  }
  return row;
}

/** Suggested payoff for releasing one pledge on a date (principal + interest to date). */
export async function quoteDeposit(id: number, branchId: number, closingDate: string, ratePercent?: number) {
  const row = await findDeposit(id, branchId);
  if (row.batchId) {
    const batch = await loadBatch(row.batchId, branchId);
    if (batch.status === 'open') return { batchId: batch.id, ...quoteBatch(batch, [row.id], closingDate) };
  }
  return { batchId: null, ...singleQuote(row, closingDate, ratePercent ?? 0), releasingAll: true };
}

export async function settleBankDeposit(
  id: number,
  branchId: number,
  input: {
    closingDate: string;
    securityPin: string;
    amountRepaid?: number;
    interestPaid?: number;
    ratePercent?: number;
    paymentMode?: PaymentMode;
  },
  userId = 1
) {
  assertSecurityPin(input.securityPin);
  const row = await findDeposit(id, branchId);
  if (row.isBankSettled) {
    throw new AppError(409, 'ALREADY_SETTLED', 'Bank deposit is already settled');
  }
  const mode = input.paymentMode ?? 'cash';

  // A pledge in an open batch is repaid against the batch's bank loan.
  if (row.batchId) {
    const batch = await loadBatch(row.batchId, branchId);
    if (batch.status === 'open') {
      const q = quoteBatch(batch, [row.id], input.closingDate);
      const split = await applyBatchRelease(
        batch,
        [row.id],
        {
          amountRepaid: input.amountRepaid ?? q.total,
          interestPaid: input.interestPaid,
          interestDue: q.interest,
          releaseDate: input.closingDate,
          paymentMode: mode,
        },
        userId
      );
      return { id, loanId: Number(row.loanId), isBankSettled: true, closingDate: input.closingDate, ...split, paymentMode: mode };
    }
  }

  const q = singleQuote(row, input.closingDate, input.ratePercent ?? 0);
  const amountRepaid = input.amountRepaid ?? q.total;
  const split = splitRepayment(amountRepaid, q.interest, input.interestPaid);
  const date = parseDateOnly(input.closingDate);
  if (row.depositDate && date < row.depositDate) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Release date is before the deposit date');
  }
  if (mode === 'cash' && amountRepaid > 0) await assertCashDayOpen(branchId, date);
  const userName = await staffName(userId);

  // Release, repayment split, cash-book interest and both GL entries succeed or fail together.
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.bankDeposit.update({
      where: { id: row.id },
      data: { isBankSettled: true, closingDate: date, releasedAmount: amountRepaid },
    });
    if (row.batchId) await reduceBatch(tx, row.batchId, split.principal, date);
    await recordRepayment(tx, {
      branchId,
      date,
      bankName: row.bankName,
      batchId: row.batchId,
      depositId: row.id,
      split,
      mode,
      userId,
    });
    await postPrincipalRepaid(tx, {
      branchId,
      date,
      principal: split.principal,
      mode,
      description: `Bank loan principal repaid ${row.bankName}${row.receiptNo ? ` ${row.receiptNo}` : ''}, loan #${row.loan.invoiceNo}`,
      ref: `deposit-${row.id}`,
      userId,
    });
    // The rate is not stored on a single pledge, so it goes into the expense description.
    await recordInterestExpense(tx, {
      branchId,
      date,
      interest: split.interest,
      mode,
      description: `Bank interest ${row.bankName}${row.receiptNo ? ` ${row.receiptNo}` : ''}, loan #${row.loan.invoiceNo} (₹${q.principal} @ ${q.ratePercent}% p.a., ${q.days} days)`,
      ref: `deposit-${row.id}`,
      userId,
      userName,
    });
    return u;
  });

  await onVaultLoanEvent(updated.loanId, 'from_bank', userId);

  return {
    id: Number(updated.id),
    loanId: Number(updated.loanId),
    isBankSettled: true,
    closingDate: updated.closingDate?.toISOString().slice(0, 10),
    ...split,
    paymentMode: mode,
  };
}

export async function listEligibleLoans(branchId: number, search?: string, page = 1, limit = 20) {
  const where: Prisma.LoanWhereInput = {
    branchId,
    isSettled: 0,
    bankDeposits: { none: { isBankSettled: false } },
  };

  if (search?.trim()) {
    const q = search.trim();
    const numericId = Number(q);
    if (Number.isInteger(numericId) && numericId > 0) {
      where.OR = [
        { invoiceNo: BigInt(numericId) },
        { customer: { customerId: BigInt(numericId), isDeleted: false } },
      ];
    } else {
      where.customer = {
        isDeleted: false,
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { mobileNo: { contains: q } },
        ],
      };
    }
  }

  const [rows, total] = await Promise.all([
    prisma.loan.findMany({
      where,
      include: {
        customer: { select: { name: true, customerId: true, mobileNo: true } },
      },
      orderBy: { invoiceNo: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.loan.count({ where }),
  ]);

  return {
    items: rows.map((r) => ({
      id: Number(r.id),
      invoiceNo: Number(r.invoiceNo),
      customerName: r.customer.name,
      customerId: Number(r.customer.customerId),
      mobileNo: r.customer.mobileNo,
      loanAmount: dec(r.loanAmount),
      netWeightGold: dec(r.netWeightGold),
      netWeightSilver: dec(r.netWeightSilver),
      commodityTypeId: r.commodityTypeId,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function createBankDepositBatch(
  input: {
    bankName: string;
    receiptNo?: string;
    depositDate: string;
    maturityDate?: string;
    ratePercent?: number;
    items: Array<{ loanId: number; depositAmount: number }>;
  },
  branchId: number,
  userId = 1
) {
  const created: Array<{ id: number; loanId: number; depositAmount: number }> = [];
  const errors: Array<{ loanId: number; message: string }> = [];
  let batchId: number | null = null;
  const maturityDate = maturityFor(input.depositDate, input.maturityDate);

  await prisma.$transaction(async (tx) => {
    // One bank loan covering all the pledges in this batch; its balance falls as gold is released.
    const batch = await tx.bankPledgeBatch.create({
      data: {
        branchId,
        bankName: input.bankName,
        bankLoanNo: input.receiptNo ?? '',
        amount: 0,
        balance: 0,
        ratePercent: input.ratePercent ?? 0,
        pledgeDate: parseDateOnly(input.depositDate),
        maturityDate,
        createdBy: userId,
      },
    });
    batchId = batch.id;
    for (const item of input.items) {
      try {
        const loan = await tx.loan.findUnique({
          where: { id: BigInt(item.loanId) },
          include: { bankDeposits: { where: { isBankSettled: false } } },
        });
        if (!loan || loan.branchId !== branchId) {
          errors.push({ loanId: item.loanId, message: 'Loan not found' });
          continue;
        }
        if (loan.isSettled !== 0) {
          errors.push({ loanId: item.loanId, message: 'Loan is not open' });
          continue;
        }
        if (loan.bankDeposits.length > 0) {
          errors.push({ loanId: item.loanId, message: 'Already has open bank deposit' });
          continue;
        }

        const row = await tx.bankDeposit.create({
          data: {
            loanId: loan.id,
            customerId: loan.customerId,
            bankName: input.bankName,
            receiptNo: input.receiptNo ?? '',
            depositAmount: item.depositAmount,
            depositDate: parseDateOnly(input.depositDate),
            maturityDate,
            batchId: batch.id,
            createdBy: BigInt(userId),
          },
        });
        created.push({
          id: Number(row.id),
          loanId: item.loanId,
          depositAmount: dec(row.depositAmount),
        });
      } catch {
        errors.push({ loanId: item.loanId, message: 'Failed to create deposit' });
      }
    }
    const total = created.reduce((sum, c) => sum + c.depositAmount, 0);
    await tx.bankPledgeBatch.update({ where: { id: batch.id }, data: { amount: total, balance: total } });
    // Money received from the bank for the whole batch, saved with the batch.
    if (total > 0) {
      await postAppJournal(tx, {
        branchId,
        date: parseDateOnly(input.depositDate),
        description: `Bank loan received ${input.bankName}${input.receiptNo ? ` ${input.receiptNo}` : ''} batch #${batch.id}`,
        lines: bankBorrowingLines(round2(total)),
        ref: { type: 'bank_borrowing', id: `batch-${batch.id}` },
        userId,
      });
    }
  }, { timeout: 30_000 });

  if (created.length === 0) {
    throw new AppError(422, 'BATCH_FAILED', 'No deposits were created', { errors });
  }
  for (const c of created) await onVaultLoanEvent(BigInt(c.loanId), 'to_bank', userId);

  return { batchId, created, errors, successCount: created.length, errorCount: errors.length };
}

// ─── Bank pledge batches (one bank loan, many customer loans) ───────────────

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
export type PaymentMode = 'cash' | 'bank';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Lowers the batch balance by the principal repaid; closes it when every pledge is released. */
async function reduceBatch(tx: Tx, batchId: number, principalRepaid: number, date: Date) {
  const batch = await tx.bankPledgeBatch.findUnique({ where: { id: batchId } });
  if (!batch) return;
  const open = await tx.bankDeposit.count({ where: { batchId, isBankSettled: false } });
  const balance = round2(Math.max(0, dec(batch.balance) - principalRepaid));
  await tx.bankPledgeBatch.update({
    where: { id: batchId },
    data: {
      balance: open === 0 ? 0 : balance,
      ...(open === 0 ? { status: 'closed', closedDate: date } : {}),
    },
  });
}

/**
 * Cash-book entries cannot go on a day that is already closed. Also makes sure the day's
 * cash-book row exists before the release transaction writes to that day.
 */
async function assertCashDayOpen(branchId: number, date: Date) {
  try {
    await assertDayOpen(branchId, formatDateOnly(date));
  } catch (e) {
    if (e instanceof AppError && e.code === 'DAY_CLOSED') {
      throw new AppError(409, 'DAY_CLOSED', 'Cannot pay the bank in cash on a closed day');
    }
    throw e;
  }
}

async function staffName(userId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return user?.name ?? 'Staff';
}

/**
 * Keeps the split of a repayment to the bank. Cash-mode principal leaves the drawer through
 * this row (the cash book reads it); the interest part is only stored for reference, because
 * cash interest already reaches the cash book as an expense entry.
 */
async function recordRepayment(
  tx: Tx,
  p: {
    branchId: number;
    date: Date;
    bankName: string;
    batchId: number | null;
    depositId?: bigint | null;
    split: { interest: number; principal: number };
    mode: PaymentMode;
    userId: number;
  }
) {
  if (p.split.interest <= 0 && p.split.principal <= 0) return;
  await tx.bankLoanRepayment.create({
    data: {
      branchId: p.branchId,
      repaymentDate: p.date,
      bankName: p.bankName.slice(0, 200),
      batchId: p.batchId,
      depositId: p.depositId ?? null,
      principal: p.split.principal,
      interest: p.split.interest,
      paymentMode: p.mode,
      createdBy: p.userId,
    },
  });
}

/** GL for principal repaid to the bank: Dr 2200 Bank borrowings, Cr 1000 Cash or 1010 Bank. */
async function postPrincipalRepaid(tx: Tx, p: {
  branchId: number;
  date: Date;
  principal: number;
  mode: PaymentMode;
  description: string;
  ref: string;
  userId: number;
}) {
  if (p.principal <= 0) return;
  await postAppJournal(tx, {
    branchId: p.branchId,
    date: p.date,
    description: `${p.description}, paid by ${p.mode}`,
    lines: bankPrincipalLines(p.principal, p.mode),
    ref: { type: 'bank_principal', id: p.ref },
    userId: p.userId,
  });
}

/**
 * Books bank interest as an expense. Cash: a cash-book expense entry plus GL (Dr 5000 Interest
 * Expense, Cr 1000 Cash). Bank: GL only (Cr 1010 bank), so the cash drawer is not touched.
 */
async function recordInterestExpense(
  tx: Tx,
  p: {
    branchId: number;
    date: Date;
    interest: number;
    mode: PaymentMode;
    description: string;
    ref: string;
    userId: number;
    userName: string;
  }
) {
  if (p.interest <= 0) return;
  const description = `${p.description}, paid by ${p.mode}`.slice(0, 250);
  if (p.mode === 'cash') {
    // Same row the expense book's createEntry writes (the day was checked open before the transaction).
    await tx.incomeExpense.create({
      data: {
        userName: p.userName,
        description,
        category: 2,
        amount: p.interest,
        entryDate: p.date,
        branchId: p.branchId,
        createdBy: BigInt(p.userId),
      },
    });
  }
  await postAppJournal(tx, {
    branchId: p.branchId,
    date: p.date,
    description,
    lines: bankInterestLines(p.interest, p.mode),
    ref: { type: 'bank_interest', id: p.ref },
    userId: p.userId,
  });
}

async function loadBatch(batchId: number, branchId: number) {
  const batch = await prisma.bankPledgeBatch.findUnique({
    where: { id: batchId },
    include: { deposits: { select: { id: true, loanId: true, depositAmount: true, isBankSettled: true, closingDate: true } } },
  });
  if (!batch) throw new AppError(404, 'BATCH_NOT_FOUND', 'Bank batch not found');
  if (batch.branchId !== branchId) throw new AppError(403, 'BRANCH_FORBIDDEN', 'Batch does not belong to the selected branch');
  return batch;
}
type LoadedBatch = Awaited<ReturnType<typeof loadBatch>>;

/** Interest accrued on a batch's outstanding balance up to a date (0 once closed). */
function batchAccrual(
  batch: {
    balance: Prisma.Decimal;
    ratePercent: Prisma.Decimal;
    pledgeDate: Date;
    status: string;
    deposits: Array<{ isBankSettled: boolean; closingDate: Date | null }>;
  },
  asOf: string
) {
  if (batch.status !== 'open') return { interestFrom: null as string | null, days: 0, interest: 0 };
  return batchAccruedInterest(
    {
      balance: dec(batch.balance),
      ratePercent: dec(batch.ratePercent),
      pledgeDate: iso(batch.pledgeDate)!,
      releaseDates: batch.deposits.filter((d) => d.isBankSettled && d.closingDate).map((d) => iso(d.closingDate)!),
    },
    asOf
  );
}

/** Suggested payoff for releasing some pledges of a batch: their principal + all interest due. */
function quoteBatch(batch: LoadedBatch, ids: bigint[], asOf: string) {
  const open = batch.deposits.filter((d) => !d.isBankSettled);
  const selected = open.filter((d) => ids.includes(d.id));
  const releasingAll = selected.length > 0 && selected.length === open.length;
  const balance = dec(batch.balance);
  const principal = releasePrincipal(selected.reduce((s, d) => s + dec(d.depositAmount), 0), balance, releasingAll);
  const acc = batchAccrual(batch, asOf);
  return {
    balance,
    ratePercent: dec(batch.ratePercent),
    interestFrom: acc.interestFrom,
    days: acc.days,
    interest: acc.interest,
    principal,
    total: round2(principal + acc.interest),
    releasingAll,
  };
}

export async function quoteBatchRelease(batchId: number, branchId: number, depositIds: number[], releaseDate: string) {
  const batch = await loadBatch(batchId, branchId);
  return quoteBatch(batch, depositIds.map((id) => BigInt(id)), releaseDate);
}

/**
 * Releases pledges from an open batch. The repayment pays interest first; only the rest
 * lowers the batch balance. Each released pledge records its share of the amount repaid.
 */
async function applyBatchRelease(
  batch: LoadedBatch,
  ids: bigint[],
  input: { amountRepaid: number; interestPaid?: number; interestDue: number; releaseDate: string; paymentMode: PaymentMode },
  userId: number
) {
  if (batch.status !== 'open') throw new AppError(409, 'BATCH_CLOSED', 'This bank batch is already closed');
  const deposits = batch.deposits.filter((d) => ids.includes(d.id));
  if (deposits.length !== ids.length) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Some pledges are not part of this batch');
  }
  if (deposits.some((d) => d.isBankSettled)) {
    throw new AppError(409, 'ALREADY_SETTLED', 'Some selected pledges are already released');
  }
  const date = parseDateOnly(input.releaseDate);
  if (date < batch.pledgeDate) throw new AppError(422, 'VALIDATION_ERROR', 'Release date is before the pledge date');

  const split = splitRepayment(input.amountRepaid, input.interestDue, input.interestPaid);
  if (split.principal > dec(batch.balance) + 0.005) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Principal repaid is more than the batch balance', {
      balance: dec(batch.balance),
      interest: split.interest,
    });
  }
  if (input.paymentMode === 'cash' && input.amountRepaid > 0) await assertCashDayOpen(batch.branchId, date);
  const userName = await staffName(userId);
  const acc = batchAccrual(batch, input.releaseDate);

  const selectedTotal = deposits.reduce((s, d) => s + dec(d.depositAmount), 0);
  // Releases, repayment split, cash-book interest and both GL entries succeed or fail together.
  await prisma.$transaction(async (tx) => {
    let remaining = input.amountRepaid;
    for (const [i, d] of deposits.entries()) {
      const share =
        i === deposits.length - 1
          ? round2(remaining)
          : round2((input.amountRepaid * dec(d.depositAmount)) / (selectedTotal || 1));
      remaining -= share;
      await tx.bankDeposit.update({
        where: { id: d.id },
        data: { isBankSettled: true, closingDate: date, releasedAmount: share },
      });
    }
    await reduceBatch(tx, batch.id, split.principal, date);
    await recordRepayment(tx, {
      branchId: batch.branchId,
      date,
      bankName: batch.bankName,
      batchId: batch.id,
      depositId: deposits.length === 1 ? deposits[0].id : null,
      split,
      mode: input.paymentMode,
      userId,
    });
    await postPrincipalRepaid(tx, {
      branchId: batch.branchId,
      date,
      principal: split.principal,
      mode: input.paymentMode,
      description: `Bank loan principal repaid ${batch.bankName}${batch.bankLoanNo ? ` ${batch.bankLoanNo}` : ''} batch #${batch.id}`,
      ref: `batch-${batch.id}-${input.releaseDate}`,
      userId,
    });
    // Rate and period are not stored per repayment, so they go into the expense description.
    await recordInterestExpense(tx, {
      branchId: batch.branchId,
      date,
      interest: split.interest,
      mode: input.paymentMode,
      description: `Bank interest ${batch.bankName}${batch.bankLoanNo ? ` ${batch.bankLoanNo}` : ''} batch #${batch.id} (₹${dec(batch.balance)} @ ${dec(batch.ratePercent)}% p.a., ${acc.days} days from ${acc.interestFrom ?? '-'})`,
      ref: `batch-${batch.id}-${input.releaseDate}`,
      userId,
      userName,
    });
  });
  for (const d of deposits) await onVaultLoanEvent(d.loanId, 'from_bank', userId);
  return split;
}

export async function listBatches(branchId: number, status?: 'open' | 'closed') {
  const rows = await prisma.bankPledgeBatch.findMany({
    where: { branchId, ...(status ? { status } : {}) },
    include: { deposits: { select: { id: true, isBankSettled: true, closingDate: true } } },
    orderBy: { pledgeDate: 'desc' },
    take: 200,
  });
  const today = todayInIndia();
  return rows.map((b) => {
    // Interest owed to the bank today on the outstanding balance (0 once closed)
    const accrued = batchAccrual(b, today);
    return {
      id: b.id,
      bankName: b.bankName,
      bankLoanNo: b.bankLoanNo,
      amount: dec(b.amount),
      balance: dec(b.balance),
      ratePercent: dec(b.ratePercent),
      pledgeDate: b.pledgeDate.toISOString().slice(0, 10),
      maturityDate: iso(b.maturityDate),
      closedDate: b.closedDate?.toISOString().slice(0, 10) ?? null,
      status: b.status,
      pledges: b.deposits.length,
      openPledges: b.deposits.filter((d) => !d.isBankSettled).length,
      accruedInterest: accrued.interest,
      interestFrom: accrued.interestFrom,
      interestDays: accrued.days,
    };
  });
}

export async function getBatch(id: number, branchId: number) {
  const b = await prisma.bankPledgeBatch.findUnique({
    where: { id },
    include: {
      deposits: {
        include: { loan: { include: { customer: { select: { name: true, mobileNo: true } } } } },
        orderBy: { id: 'asc' },
      },
    },
  });
  if (!b) throw new AppError(404, 'BATCH_NOT_FOUND', 'Bank batch not found');
  if (b.branchId !== branchId) throw new AppError(403, 'BRANCH_FORBIDDEN', 'Batch does not belong to the selected branch');
  return {
    ...(await listBatches(branchId)).find((x) => x.id === id),
    deposits: b.deposits.map((d) => ({
      id: Number(d.id),
      loanId: Number(d.loanId),
      invoiceNo: Number(d.loan.invoiceNo),
      customerName: d.loan.customer.name,
      depositAmount: dec(d.depositAmount),
      releasedAmount: dec(d.releasedAmount),
      isBankSettled: d.isBankSettled,
      maturityDate: iso(d.maturityDate),
      closingDate: d.closingDate?.toISOString().slice(0, 10) ?? null,
    })),
  };
}

/** Corrects a batch's due date (e.g. the bank gave 6 months); its pledges still at the bank follow. */
export async function updateBatchMaturity(batchId: number, branchId: number, maturityDate: string) {
  const batch = await prisma.bankPledgeBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw new AppError(404, 'BATCH_NOT_FOUND', 'Bank batch not found');
  if (batch.branchId !== branchId) throw new AppError(403, 'BRANCH_FORBIDDEN', 'Batch does not belong to the selected branch');
  const date = parseDateOnly(maturityDate);
  if (date < batch.pledgeDate) throw new AppError(422, 'VALIDATION_ERROR', 'Maturity date is before the pledge date');
  await prisma.$transaction([
    prisma.bankPledgeBatch.update({ where: { id: batchId }, data: { maturityDate: date } }),
    prisma.bankDeposit.updateMany({ where: { batchId, isBankSettled: false }, data: { maturityDate: date } }),
  ]);
  return getBatch(batchId, branchId);
}

/** Corrects the due date of a single bank pledge that is still at the bank. */
export async function updateDepositMaturity(id: number, branchId: number, maturityDate: string) {
  const row = await prisma.bankDeposit.findUnique({ where: { id: BigInt(id) }, include: { loan: { select: { branchId: true } } } });
  if (!row) throw new AppError(404, 'BANK_DEPOSIT_NOT_FOUND', 'Bank deposit not found');
  if (row.loan.branchId !== branchId) throw new AppError(403, 'BRANCH_FORBIDDEN', 'Deposit does not belong to the selected branch');
  if (row.isBankSettled) throw new AppError(409, 'ALREADY_SETTLED', 'Bank deposit is already settled');
  const date = parseDateOnly(maturityDate);
  if (row.depositDate && date < row.depositDate) throw new AppError(422, 'VALIDATION_ERROR', 'Maturity date is before the deposit date');
  const u = await prisma.bankDeposit.update({ where: { id: row.id }, data: { maturityDate: date } });
  return { id: Number(u.id), maturityDate: iso(u.maturityDate) };
}

/**
 * Partial release: repay the bank for some of the pledges in a batch and take that gold back.
 * Interest due is paid first; the rest of the repayment lowers the batch balance.
 */
export async function releaseFromBatch(
  batchId: number,
  branchId: number,
  input: {
    depositIds: number[];
    amountRepaid: number;
    interestPaid?: number;
    paymentMode?: PaymentMode;
    releaseDate: string;
    securityPin: string;
  },
  userId = 1
) {
  assertSecurityPin(input.securityPin);
  const batch = await loadBatch(batchId, branchId);
  const ids = [...new Set(input.depositIds)].map((id) => BigInt(id));
  const q = quoteBatch(batch, ids, input.releaseDate);
  await applyBatchRelease(
    batch,
    ids,
    {
      amountRepaid: input.amountRepaid,
      interestPaid: input.interestPaid,
      interestDue: q.interest,
      releaseDate: input.releaseDate,
      paymentMode: input.paymentMode ?? 'cash',
    },
    userId
  );
  return getBatch(batchId, branchId);
}
