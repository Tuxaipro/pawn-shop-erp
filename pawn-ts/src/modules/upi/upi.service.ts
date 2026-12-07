import { Prisma } from '@prisma/client';
import { logAudit } from '../../lib/audit.service.js';
import { postJournalEntry } from '../../lib/gl-posting.js';
import { buildLoanInterestCalc, dec, getOpenLoanOrThrow } from '../../lib/loan-helper.js';
import { todayInIndia } from '../../lib/loan-dates.js';
import { prisma } from '../../lib/prisma.js';
import { buildUpiLink, isValidVpa, makeRefCode, normalizeUtr, normalizeVpa } from '../../lib/upi.js';
import { round2 } from '../../lib/valuation.js';
import { AppError } from '../../shared/errors.js';
import { endOfDayIndia } from '../approvals/approval-rules.js';
import { createPartPayment } from '../interest/interest.service.js';
import { notifyLoanEvent } from '../notifications/notification-events.js';
import { closeLoan } from '../renewals/renewal.service.js';
import { getOrganizationSettings } from '../settings/organization.service.js';

export type UpiPurpose = 'interest' | 'part_payment' | 'closure';
export type IntentSource = 'counter' | 'portal';

// ─── branch UPI settings ───────────────────────────────────────────────────

export async function getBranchUpi(branchId: number) {
  const b = await prisma.branch.findFirst({
    where: { id: branchId },
    select: { id: true, name: true, upiVpa: true, upiPayeeName: true, upiEnabled: true },
  });
  if (!b) throw new AppError(404, 'NOT_FOUND', 'Branch not found');
  return b;
}

export async function updateBranchUpi(branchId: number, input: { upiVpa: string; upiPayeeName: string; upiEnabled: boolean }) {
  const vpa = normalizeVpa(input.upiVpa);
  if (input.upiEnabled && !isValidVpa(vpa)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'UPI ID must look like name@bank');
  }
  if (input.upiEnabled && !input.upiPayeeName.trim()) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Enter the name customers will see');
  }
  await getBranchUpi(branchId);
  return prisma.branch.update({
    where: { id: branchId },
    data: { upiVpa: vpa || null, upiPayeeName: input.upiPayeeName.trim() || null, upiEnabled: input.upiEnabled },
    select: { id: true, name: true, upiVpa: true, upiPayeeName: true, upiEnabled: true },
  });
}

// ─── amounts due ───────────────────────────────────────────────────────────

/**
 * Today's amounts from the interest calculation: interest still unpaid (incl. penal, less
 * interest already paid and any advance interest) and the full closing amount.
 */
export function splitDue(
  calc: { netPayable: number; interestAmount: number; penalInterest: number; advanceInterestCredit: number } | null,
  loanAmount: number,
  interestPaid: number
) {
  const closure = Math.max(0, Math.round(calc?.netPayable ?? loanAmount));
  const interest = calc
    ? Math.min(closure, Math.max(0, Math.round(calc.interestAmount + calc.penalInterest - interestPaid - calc.advanceInterestCredit)))
    : 0;
  return { closure, interest, principal: closure - interest };
}

/** What the customer owes today: interest (incl. penal) and the full closing amount. */
export async function dueToday(loanId: number, branchId?: number) {
  const loan = await getOpenLoanOrThrow(loanId, branchId);
  if (loan.isSettled !== 0) throw new AppError(409, 'LOAN_CLOSED', 'This loan is already closed');
  const calc = buildLoanInterestCalc(loan, new Date());
  const interestPaid = loan.partPayments.reduce((s, p) => s + dec(p.interestPart), 0);
  return { loan, ...splitDue(calc, dec(loan.loanAmount), interestPaid) };
}

function intentAmount(purpose: UpiPurpose, due: { interest: number; closure: number }, requested?: number) {
  if (purpose === 'interest') {
    if (due.interest <= 0) throw new AppError(422, 'NOTHING_DUE', 'No interest is due today');
    return due.interest;
  }
  if (purpose === 'closure') return due.closure;
  const amt = round2(requested ?? 0);
  if (!(amt >= 1)) throw new AppError(422, 'VALIDATION_ERROR', 'Enter the amount');
  if (amt >= due.closure) throw new AppError(422, 'VALIDATION_ERROR', 'For the full amount, choose "Close loan"');
  return amt;
}

// ─── intents ───────────────────────────────────────────────────────────────

type IntentRow = Prisma.PaymentIntentGetPayload<{
  include: { branch: { select: { name: true; upiVpa: true; upiPayeeName: true } }; loan: { select: { invoiceNo: true } }; customer: { select: { name: true; mobileNo: true } } };
}>;

const intentInclude = {
  branch: { select: { name: true, upiVpa: true, upiPayeeName: true } },
  loan: { select: { invoiceNo: true } },
  customer: { select: { name: true, mobileNo: true } },
} as const;

function maskMobile(m: string) {
  const d = m.replace(/\D/g, '');
  return d.length >= 4 ? `${'x'.repeat(Math.max(0, d.length - 4))}${d.slice(-4)}` : '';
}

export function serializeIntent(i: IntentRow, opts: { forPortal?: boolean } = {}) {
  const amount = dec(i.amount);
  const receiptNo = String(i.loan.invoiceNo);
  return {
    id: i.id,
    branchId: i.branchId,
    branchName: i.branch.name,
    loanId: Number(i.loanId),
    receiptNo,
    customerName: i.customer.name,
    ...(opts.forPortal ? {} : { customerMobile: maskMobile(i.customer.mobileNo) }),
    purpose: i.purpose as UpiPurpose,
    amount,
    refCode: i.refCode,
    status: i.status,
    source: i.source,
    utr: opts.forPortal ? null : i.utr,
    customerUtr: i.customerUtr,
    payeeVpa: i.branch.upiVpa,
    payeeName: i.branch.upiPayeeName,
    upiLink:
      i.branch.upiVpa && i.status !== 'confirmed' && i.status !== 'rejected' && i.status !== 'expired'
        ? buildUpiLink({
            vpa: i.branch.upiVpa,
            payeeName: i.branch.upiPayeeName ?? i.branch.name,
            amount,
            note: `Receipt ${receiptNo} ${i.refCode}`,
            refCode: i.refCode,
          })
        : null,
    expiresAt: i.expiresAt.toISOString(),
    submittedAt: i.submittedAt?.toISOString() ?? null,
    confirmedAt: i.confirmedAt?.toISOString() ?? null,
    rejectReason: i.rejectReason,
    appliedRef: i.appliedRef,
    createdAt: i.createdAt.toISOString(),
  };
}

async function expireOld() {
  await prisma.paymentIntent.updateMany({
    where: { status: { in: ['created', 'submitted'] }, expiresAt: { lt: new Date() } },
    data: { status: 'expired' },
  });
}

/**
 * A QR for the exact amount due today. Reuses today's open intent for the same loan and
 * purpose (and amount), so the customer sees the same QR if the page is opened twice.
 */
export async function createIntent(input: {
  loanId: number;
  branchId?: number;
  purpose: UpiPurpose;
  amount?: number;
  source: IntentSource;
  userId?: number;
}) {
  await expireOld();
  const due = await dueToday(input.loanId, input.branchId);
  const branch = await getBranchUpi(due.loan.branchId);
  if (!branch.upiEnabled || !branch.upiVpa) {
    throw new AppError(409, 'UPI_NOT_SET_UP', 'UPI payments are not set up for this branch');
  }
  if (input.purpose === 'closure' && due.loan.bankDeposits.length > 0) {
    throw new AppError(409, 'REPLEDGED', 'This gold is pledged with a bank; release it before closing the loan');
  }
  const amount = intentAmount(input.purpose, due, input.amount);

  const existing = await prisma.paymentIntent.findFirst({
    where: {
      loanId: due.loan.id,
      purpose: input.purpose,
      amount,
      status: { in: ['created', 'submitted'] },
    },
    include: intentInclude,
    orderBy: { id: 'desc' },
  });
  if (existing) return serializeIntent(existing, { forPortal: input.source === 'portal' });

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const row = await prisma.paymentIntent.create({
        data: {
          branchId: due.loan.branchId,
          loanId: due.loan.id,
          customerId: due.loan.customerId,
          purpose: input.purpose,
          amount,
          refCode: makeRefCode(),
          source: input.source,
          createdBy: input.userId ?? null,
          expiresAt: endOfDayIndia(),
        },
        include: intentInclude,
      });
      return serializeIntent(row, { forPortal: input.source === 'portal' });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue; // refCode clash
      throw e;
    }
  }
  throw new AppError(500, 'REF_CODE', 'Could not create a payment reference; try again');
}

async function findIntent(id: number, branchIds?: number[]) {
  const row = await prisma.paymentIntent.findFirst({
    where: { id, ...(branchIds ? { branchId: { in: branchIds } } : {}) },
    include: intentInclude,
  });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Payment not found');
  return row;
}

export async function getIntent(id: number, branchIds?: number[]) {
  await expireOld();
  return serializeIntent(await findIntent(id, branchIds));
}

/** Portal: the customer says they have paid. Staff still confirm against the bank. */
export async function submitIntent(id: number, customerId: bigint, customerUtr?: string) {
  await expireOld();
  const row = await prisma.paymentIntent.findFirst({ where: { id, customerId }, include: intentInclude });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Payment not found');
  if (row.status === 'expired') throw new AppError(409, 'EXPIRED', 'This QR has expired; open the loan again for today’s amount');
  if (row.status !== 'created' && row.status !== 'submitted') return serializeIntent(row, { forPortal: true });
  const utr = customerUtr ? normalizeUtr(customerUtr) : null;
  if (customerUtr && !utr) throw new AppError(422, 'VALIDATION_ERROR', 'The UPI reference should be 6-30 letters or digits');
  const updated = await prisma.paymentIntent.update({
    where: { id },
    data: { status: 'submitted', submittedAt: new Date(), customerUtr: utr ?? row.customerUtr },
    include: intentInclude,
  });
  return serializeIntent(updated, { forPortal: true });
}

async function postUpiJournal(branchId: number, description: string, principal: number, interest: number, ref: string, userId: number) {
  const org = await getOrganizationSettings();
  if (!org?.modules?.gl) return;
  const exists = await prisma.glAccount.findFirst({ where: { branchId, code: '1010' } });
  if (!exists) {
    await prisma.glAccount.create({
      data: { branchId, code: '1010', nameEn: 'UPI Receipts (Bank)', nameTa: 'UPI வரவு (வங்கி)', accountType: 'asset' },
    });
  }
  const lines = [
    { accountCode: '1010', debit: round2(principal + interest) },
    ...(principal > 0 ? [{ accountCode: '1100', credit: round2(principal) }] : []),
    ...(interest > 0 ? [{ accountCode: '4000', credit: round2(interest) }] : []),
  ];
  try {
    await postJournalEntry(branchId, new Date(), description, lines, { type: 'upi', id: ref }, userId);
  } catch (e) {
    // Books are secondary: never undo a confirmed payment because a GL account is missing.
    console.error('[upi] journal entry not posted:', (e as Error).message);
  }
}

/**
 * Staff saw the credit in the shop's bank / UPI business app: post the payment.
 * Only the bank record counts (never a screenshot). A UTR can be used once per branch.
 */
export async function confirmIntent(id: number, utrInput: string, user: { id: number; branchIds: number[] }) {
  await expireOld();
  const row = await findIntent(id, user.branchIds);
  if (row.status === 'expired') {
    throw new AppError(409, 'EXPIRED', 'This payment request expired at day end. Create a new one for today’s amount.');
  }
  if (row.status !== 'created' && row.status !== 'submitted') {
    throw new AppError(409, 'NOT_PENDING', `Already ${row.status}`);
  }
  const utr = normalizeUtr(utrInput);
  if (!utr) throw new AppError(422, 'VALIDATION_ERROR', 'Enter the UPI reference (UTR) from your bank app');

  const dup = await prisma.paymentIntent.findFirst({ where: { branchId: row.branchId, utr }, select: { id: true } });
  if (dup) throw new AppError(409, 'DUPLICATE_UTR', 'This UTR was already used for another payment');

  const previous = row.status;
  // Claim first: a double click cannot post the payment twice.
  try {
    const claimed = await prisma.paymentIntent.updateMany({
      where: { id, status: previous },
      data: { status: 'confirmed', utr, confirmedBy: user.id, confirmedAt: new Date() },
    });
    if (claimed.count === 0) throw new AppError(409, 'NOT_PENDING', 'Already handled');
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new AppError(409, 'DUPLICATE_UTR', 'This UTR was already used for another payment');
    }
    throw e;
  }

  const amount = dec(row.amount);
  const loanId = Number(row.loanId);
  try {
    let appliedRef: string;
    let principal = 0;
    let interest = 0;
    if (row.purpose === 'closure') {
      const due = await dueToday(loanId, row.branchId);
      if (Math.round(due.closure) > Math.round(amount)) {
        throw new AppError(409, 'AMOUNT_CHANGED', `The closing amount is now ₹${due.closure}; this payment is ₹${amount}. Record it as a part payment instead.`);
      }
      principal = due.principal;
      interest = round2(amount - principal);
      await closeLoan(
        loanId,
        row.branchId,
        amount,
        todayInIndia(),
        undefined,
        0,
        user.id,
        // Staff confirming a UPI credit with no discount needs no PIN or approval.
        { actor: { userId: user.id, role: 'CASHIER' }, approved: true },
        { settlementMode: 'upi', awaitingRelease: row.source === 'portal' }
      );
      appliedRef = `CLOSE-${loanId}`;
    } else {
      const pp = await createPartPayment(loanId, row.branchId, amount, todayInIndia(), user.id, { paymentMode: 'upi' });
      principal = pp.principalPart;
      interest = pp.interestPart;
      appliedRef = `PP-${pp.id}`;
    }
    const done = await prisma.paymentIntent.update({ where: { id }, data: { appliedRef }, include: intentInclude });
    await postUpiJournal(row.branchId, `UPI ${row.purpose} receipt ${row.loan.invoiceNo} (UTR ${utr})`, principal, interest, String(id), user.id);
    await logAudit(user.id, 'UPI_CONFIRM', 'payment_intent', String(id), { utr, amount, loanId, purpose: row.purpose });
    if (row.purpose === 'closure') await notifyLoanEvent('payment_received', row.loanId, { amount, balance: 0 });
    return serializeIntent(done);
  } catch (e) {
    await prisma.paymentIntent.update({
      where: { id },
      data: { status: previous, utr: null, confirmedBy: null, confirmedAt: null },
    });
    throw e;
  }
}

export async function rejectIntent(id: number, reason: string, user: { id: number; branchIds: number[] }) {
  const row = await findIntent(id, user.branchIds);
  if (row.status !== 'created' && row.status !== 'submitted') {
    throw new AppError(409, 'NOT_PENDING', `Already ${row.status}`);
  }
  if (!reason.trim()) throw new AppError(422, 'VALIDATION_ERROR', 'Give a reason');
  const updated = await prisma.paymentIntent.update({
    where: { id },
    data: { status: 'rejected', rejectReason: reason.trim().slice(0, 300), confirmedBy: user.id, confirmedAt: new Date() },
    include: intentInclude,
  });
  await logAudit(user.id, 'UPI_REJECT', 'payment_intent', String(id), { reason });
  return serializeIntent(updated);
}

export async function listIntents(params: { branchId?: number; branchIds: number[]; status?: string; page: number; limit: number }) {
  await expireOld();
  const where: Prisma.PaymentIntentWhereInput = {
    branchId: params.branchId ? params.branchId : { in: params.branchIds },
    ...(params.status === 'pending'
      ? { status: { in: ['created', 'submitted'] } }
      : params.status
        ? { status: params.status }
        : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.paymentIntent.findMany({
      where,
      include: intentInclude,
      orderBy: [{ submittedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      skip: (params.page - 1) * params.limit,
      take: params.limit,
    }),
    prisma.paymentIntent.count({ where }),
  ]);
  return { items: rows.map((r) => serializeIntent(r)), total, page: params.page, limit: params.limit };
}

export async function pendingCount(branchIds: number[]) {
  await expireOld();
  return prisma.paymentIntent.count({ where: { branchId: { in: branchIds }, status: 'submitted' } });
}

/** Release gold for a loan closed by a portal UPI payment, after the ID check at the branch. */
export async function markReleased(loanId: number, branchId: number, userId: number) {
  const loan = await prisma.loan.findFirst({ where: { id: BigInt(loanId), branchId } });
  if (!loan) throw new AppError(404, 'LOAN_NOT_FOUND', 'Loan not found');
  if (!loan.awaitingRelease) throw new AppError(409, 'NOT_AWAITING', 'This loan is not waiting for release');
  await prisma.loan.update({ where: { id: loan.id }, data: { awaitingRelease: false, updatedBy: BigInt(userId) } });
  await logAudit(userId, 'GOLD_RELEASED', 'loan', String(loanId), {});
  return { loanId, released: true };
}

// ─── reports ───────────────────────────────────────────────────────────────

const IST = 330 * 60_000;

/** Confirmed UPI money per branch per day (India time). */
export async function upiCollectionsReport(from: string, to: string, branchIds: number[]) {
  const start = new Date(Date.parse(`${from}T00:00:00Z`) - IST);
  const end = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000 - IST);
  const rows = await prisma.paymentIntent.findMany({
    where: { status: 'confirmed', confirmedAt: { gte: start, lt: end }, branchId: { in: branchIds } },
    include: intentInclude,
    orderBy: { confirmedAt: 'asc' },
  });
  const byKey = new Map<string, { date: string; branchId: number; branchName: string; count: number; amount: number }>();
  for (const r of rows) {
    const date = new Date(r.confirmedAt!.getTime() + IST).toISOString().slice(0, 10);
    const k = `${date}|${r.branchId}`;
    const cur = byKey.get(k) ?? { date, branchId: r.branchId, branchName: r.branch.name, count: 0, amount: 0 };
    cur.count++;
    cur.amount = round2(cur.amount + dec(r.amount));
    byKey.set(k, cur);
  }
  const stale = await prisma.paymentIntent.findMany({
    where: {
      branchId: { in: branchIds },
      status: 'submitted',
      submittedAt: { lt: new Date(Date.now() - 86_400_000) },
    },
    include: intentInclude,
  });
  return {
    days: [...byKey.values()],
    total: round2(rows.reduce((s, r) => s + dec(r.amount), 0)),
    payments: rows.map((r) => serializeIntent(r)),
    unconfirmedOver24h: stale.map((r) => serializeIntent(r)),
  };
}

// ─── Bank statement matching ─────────────────────────────────────────────────

/**
 * Reads a bank statement export and suggests which pending payment requests it pays.
 * Nothing is confirmed here; staff tick the matches and confirm them (each one goes through
 * the normal confirmation, with the UTR recorded).
 */
export async function matchBankStatement(buffer: Buffer, fileName: string, branchId: number) {
  const { readGrid } = await import('../imports/import-parse.js');
  const { matchStatement, readStatement } = await import('../../lib/bank-statement.js');
  await expireOld();
  let parsed;
  try {
    parsed = readStatement(await readGrid(buffer, fileName));
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(422, 'VALIDATION_ERROR', (e as Error).message);
  }
  const pending = await prisma.paymentIntent.findMany({
    where: { branchId, status: { in: ['created', 'submitted'] } },
    include: { loan: { select: { invoiceNo: true } }, customer: { select: { name: true } } },
  });
  const used = await prisma.paymentIntent.findMany({ where: { branchId, utr: { not: null } }, select: { utr: true } });
  const { matches, unmatched } = matchStatement(
    parsed.rows,
    pending.map((p) => ({
      id: p.id,
      refCode: p.refCode,
      amount: dec(p.amount),
      customerUtr: p.customerUtr,
      createdAt: p.createdAt,
      expiresAt: p.expiresAt,
    })),
    new Set(used.map((u) => u.utr!))
  );
  const byId = new Map(pending.map((p) => [p.id, p]));
  return {
    creditsRead: parsed.rows.length,
    pendingRequests: pending.length,
    matches: matches.map((m) => {
      const p = byId.get(m.intentId)!;
      return {
        intentId: m.intentId,
        how: m.how,
        sure: m.sure,
        utr: m.utr,
        receiptNo: String(p.loan.invoiceNo),
        customerName: p.customer.name,
        purpose: p.purpose,
        amount: dec(p.amount),
        refCode: p.refCode,
        statement: { line: m.row.line, date: m.row.date, narration: m.row.narration.slice(0, 200), credit: m.row.credit },
      };
    }),
    unmatched: unmatched.slice(0, 200).map((r) => ({ line: r.line, date: r.date, narration: r.narration.slice(0, 200), credit: r.credit })),
  };
}

/** Confirm several matched requests; each is confirmed on its own so one problem does not stop the rest. */
export async function confirmMatches(items: Array<{ intentId: number; utr: string }>, user: { id: number; branchIds: number[] }) {
  const results: Array<{ intentId: number; ok: boolean; error?: string }> = [];
  for (const it of items) {
    try {
      await confirmIntent(it.intentId, it.utr, user);
      results.push({ intentId: it.intentId, ok: true });
    } catch (e) {
      results.push({ intentId: it.intentId, ok: false, error: (e as Error).message });
    }
  }
  return { confirmed: results.filter((r) => r.ok).length, results };
}
