import type { Vendor, VendorTransaction } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { dec } from '../../lib/loan-helper.js';
import { formatDateOnly, parseDateOnly } from '../../lib/loan-dates.js';
import { logAudit } from '../../lib/audit.service.js';
import { vendorTxnLines } from '../../lib/gl-accounts.js';
import { postAppJournal, reverseAppJournal } from '../../lib/gl-posting.js';
import { AppError } from '../../shared/errors.js';
import { assertDayOpen, expectedDrawerFor } from '../accounts/accounts.service.js';
import { buildVendorLedger, cashPaymentProblem, vendorBalance } from './vendor-ledger.js';

/*
 * Vendors and their bills / payments. Cash payments come out of the drawer and show in the
 * day book (accounts module); bank and UPI payments do not touch the drawer.
 * They are kept out of the income / expense book (the year-end P&L reads vendor bills
 * directly), but each bill and payment is posted to the GL:
 *   bill:    Dr 5100 General expenses / Cr 2110 Vendors payable
 *   payment: Dr 2110 Vendors payable / Cr 1000 Cash, or 1010 Bank for bank and UPI
 */

type TxnInput = {
  txnDate: string;
  amount: number;
  reference?: string;
  description?: string;
  paymentMode?: 'cash' | 'bank' | 'upi';
};

const glRef = (txnId: number) => ({ type: 'vendor_txn', id: String(txnId) });

function glDescription(vendorName: string, kind: string, reference: string) {
  return `Vendor ${kind === 'bill' ? 'bill' : 'payment'}: ${vendorName}${reference ? ` (${reference})` : ''}`;
}

/** Cash the drawer should hold on a date, for the vendor payment form. */
export async function cashAvailable(branchId: number, date: string) {
  return { date, drawerCash: await expectedDrawerFor(branchId, date) };
}

/**
 * Refuses a cash payment larger than the drawer's expected cash on that date. `addBack` is a
 * cash payment being replaced on the same date (it is already taken out of the drawer figure).
 */
async function assertCashCovers(branchId: number, date: string, amount: number, addBack = 0) {
  const drawer = await expectedDrawerFor(branchId, date);
  const problem = cashPaymentProblem(amount, drawer + addBack);
  if (problem) throw new AppError(422, 'INSUFFICIENT_CASH', problem, { drawerCash: drawer + addBack });
}

function vendorDto(v: Vendor, balanceDue: number) {
  return {
    id: v.id,
    branchId: v.branchId,
    name: v.name,
    mobileNo: v.mobileNo,
    gstin: v.gstin,
    address: v.address,
    openingBalance: dec(v.openingBalance),
    isActive: v.isActive,
    balanceDue,
    createdOn: v.createdOn.toISOString(),
  };
}

/** Loads a vendor and checks it belongs to the branch the user works on. */
export async function getVendorOrThrow(id: number) {
  const v = await prisma.vendor.findFirst({ where: { id } });
  if (!v) throw new AppError(404, 'NOT_FOUND', 'Vendor not found');
  return v;
}

async function balancesFor(vendorIds: number[]) {
  if (vendorIds.length === 0) return new Map<number, { bills: number; payments: number; last: Date | null }>();
  const rows = await prisma.vendorTransaction.groupBy({
    by: ['vendorId', 'kind'],
    where: { vendorId: { in: vendorIds } },
    _sum: { amount: true },
    _max: { txnDate: true },
  });
  const map = new Map<number, { bills: number; payments: number; last: Date | null }>();
  for (const r of rows) {
    const cur = map.get(r.vendorId) ?? { bills: 0, payments: 0, last: null };
    const amt = dec(r._sum.amount ?? 0);
    if (r.kind === 'bill') cur.bills += amt;
    else if (r.kind === 'payment') cur.payments += amt;
    const d = r._max.txnDate;
    if (d && (!cur.last || d > cur.last)) cur.last = d;
    map.set(r.vendorId, cur);
  }
  return map;
}

export async function listVendors(branchId: number, includeInactive: boolean) {
  const vendors = await prisma.vendor.findMany({
    where: { branchId, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
  });
  const sums = await balancesFor(vendors.map((v) => v.id));
  const items = vendors.map((v) => {
    const s = sums.get(v.id) ?? { bills: 0, payments: 0, last: null };
    const balanceDue = vendorBalance(dec(v.openingBalance), [
      { kind: 'bill', amount: s.bills },
      { kind: 'payment', amount: s.payments },
    ]);
    return {
      ...vendorDto(v, balanceDue),
      totalBills: s.bills,
      totalPayments: s.payments,
      lastTxnDate: s.last ? formatDateOnly(s.last) : null,
    };
  });
  return {
    items,
    totalDue: Math.round(items.reduce((sum, v) => sum + v.balanceDue, 0) * 100) / 100,
  };
}

export async function getVendor(id: number) {
  const v = await getVendorOrThrow(id);
  const s = (await balancesFor([id])).get(id) ?? { bills: 0, payments: 0, last: null };
  return vendorDto(
    v,
    vendorBalance(dec(v.openingBalance), [
      { kind: 'bill', amount: s.bills },
      { kind: 'payment', amount: s.payments },
    ])
  );
}

export async function createVendor(
  branchId: number,
  input: { name: string; mobileNo?: string; gstin?: string; address?: string; openingBalance?: number },
  userId?: number
) {
  const v = await prisma.vendor.create({
    data: {
      branchId,
      name: input.name,
      mobileNo: input.mobileNo ?? '',
      gstin: input.gstin ?? '',
      address: input.address ?? '',
      openingBalance: input.openingBalance ?? 0,
      createdBy: userId,
    },
  });
  return vendorDto(v, dec(v.openingBalance));
}

export async function updateVendor(
  id: number,
  input: { name?: string; mobileNo?: string; gstin?: string; address?: string; openingBalance?: number }
) {
  await getVendorOrThrow(id);
  await prisma.vendor.update({
    where: { id },
    data: {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.mobileNo !== undefined && { mobileNo: input.mobileNo }),
      ...(input.gstin !== undefined && { gstin: input.gstin }),
      ...(input.address !== undefined && { address: input.address }),
      ...(input.openingBalance !== undefined && { openingBalance: input.openingBalance }),
    },
  });
  return getVendor(id);
}

export async function setVendorActive(id: number, isActive: boolean) {
  await getVendorOrThrow(id);
  await prisma.vendor.update({ where: { id }, data: { isActive } });
  return getVendor(id);
}

/** Records a bill (the shop owes more) or a payment (the shop owes less). */
export async function addTransaction(
  id: number,
  kind: 'bill' | 'payment',
  input: { txnDate: string; amount: number; reference?: string; description?: string; paymentMode?: 'cash' | 'bank' | 'upi' },
  userId?: number
) {
  const v = await getVendorOrThrow(id);
  if (!v.isActive) throw new AppError(409, 'VENDOR_INACTIVE', 'Vendor is inactive');
  const paymentMode = kind === 'payment' ? (input.paymentMode ?? 'cash') : 'cash';
  // Cash payments change the drawer, so the day must still be open and hold enough cash.
  if (kind === 'payment' && paymentMode === 'cash') {
    await assertDayOpen(v.branchId, input.txnDate);
    await assertCashCovers(v.branchId, input.txnDate, input.amount);
  }
  const row = await prisma.$transaction(async (tx) => {
    const r = await tx.vendorTransaction.create({
      data: {
        vendorId: id,
        branchId: v.branchId,
        txnDate: parseDateOnly(input.txnDate),
        kind,
        amount: input.amount,
        // Bills carry no payment; the column default is kept.
        paymentMode,
        reference: input.reference ?? '',
        description: input.description ?? '',
        createdBy: userId,
      },
    });
    await postAppJournal(tx, {
      branchId: v.branchId,
      date: r.txnDate,
      description: glDescription(v.name, kind, r.reference),
      lines: vendorTxnLines(kind, input.amount, paymentMode),
      ref: glRef(r.id),
      userId,
    });
    return r;
  });
  return {
    id: row.id,
    kind: row.kind,
    amount: dec(row.amount),
    paymentMode: row.paymentMode,
    txnDate: formatDateOnly(row.txnDate),
    vendor: await getVendor(id),
  };
}

async function getTxnOrThrow(vendorId: number, txnId: number) {
  const t = await prisma.vendorTransaction.findFirst({ where: { id: txnId, vendorId } });
  if (!t) throw new AppError(404, 'NOT_FOUND', 'Vendor entry not found');
  return t;
}

const isCashPayment = (t: { kind: string; paymentMode: string }) => t.kind === 'payment' && t.paymentMode === 'cash';

function txnSnapshot(t: VendorTransaction) {
  return {
    txnDate: formatDateOnly(t.txnDate),
    kind: t.kind,
    amount: dec(t.amount),
    paymentMode: t.kind === 'payment' ? t.paymentMode : null,
    reference: t.reference,
    description: t.description,
  };
}

/**
 * Corrects a bill or payment. A cash payment cannot be moved off or onto a closed day, and
 * may not exceed the drawer's cash. The GL entry is reversed and posted again.
 */
export async function updateTransaction(vendorId: number, txnId: number, input: TxnInput, userId: number) {
  const v = await getVendorOrThrow(vendorId);
  const old = await getTxnOrThrow(vendorId, txnId);
  const kind = old.kind as 'bill' | 'payment';
  const paymentMode = kind === 'payment' ? (input.paymentMode ?? (old.paymentMode as 'cash' | 'bank' | 'upi')) : 'cash';
  const oldDate = formatDateOnly(old.txnDate);

  if (isCashPayment(old)) await assertDayOpen(v.branchId, oldDate);
  if (kind === 'payment' && paymentMode === 'cash') {
    await assertDayOpen(v.branchId, input.txnDate);
    const addBack = isCashPayment(old) && oldDate === input.txnDate ? dec(old.amount) : 0;
    await assertCashCovers(v.branchId, input.txnDate, input.amount, addBack);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const r = await tx.vendorTransaction.update({
      where: { id: old.id },
      data: {
        txnDate: parseDateOnly(input.txnDate),
        amount: input.amount,
        paymentMode,
        reference: input.reference ?? old.reference,
        description: input.description ?? old.description,
      },
    });
    await reverseAppJournal(tx, {
      branchId: v.branchId,
      date: old.txnDate,
      description: `Reversed (edited) ${glDescription(v.name, kind, old.reference)}`,
      ref: glRef(old.id),
      userId,
    });
    await postAppJournal(tx, {
      branchId: v.branchId,
      date: r.txnDate,
      description: glDescription(v.name, kind, r.reference),
      lines: vendorTxnLines(kind, input.amount, paymentMode),
      ref: glRef(r.id),
      userId,
    });
    return r;
  });

  await logAudit(userId, 'VENDOR_TXN_UPDATE', 'vendor_transaction', String(old.id), {
    branchId: v.branchId,
    vendorId,
    vendorName: v.name,
    before: txnSnapshot(old),
    after: txnSnapshot(updated),
  });
  return { ...txnSnapshot(updated), id: updated.id, vendor: await getVendor(vendorId) };
}

/** Deletes a bill or payment (not a cash payment on a closed day) and reverses its GL entry. */
export async function deleteTransaction(vendorId: number, txnId: number, userId: number) {
  const v = await getVendorOrThrow(vendorId);
  const old = await getTxnOrThrow(vendorId, txnId);
  if (isCashPayment(old)) await assertDayOpen(v.branchId, formatDateOnly(old.txnDate));

  await prisma.$transaction(async (tx) => {
    await reverseAppJournal(tx, {
      branchId: v.branchId,
      date: old.txnDate,
      description: `Reversed (deleted) ${glDescription(v.name, old.kind, old.reference)}`,
      ref: glRef(old.id),
      userId,
    });
    await tx.vendorTransaction.delete({ where: { id: old.id } });
  });

  await logAudit(userId, 'VENDOR_TXN_DELETE', 'vendor_transaction', String(old.id), {
    branchId: v.branchId,
    vendorId,
    vendorName: v.name,
    deleted: txnSnapshot(old),
  });
  return { id: old.id, deleted: true, vendor: await getVendor(vendorId) };
}

/** Ledger for a period, with the balance carried in from before `fromDate`. */
export async function getVendorLedger(id: number, fromDate?: string, toDate?: string) {
  const vendor = await getVendor(id);
  const range: { gte?: Date; lte?: Date } = {};
  if (fromDate) range.gte = parseDateOnly(fromDate);
  if (toDate) range.lte = parseDateOnly(toDate);

  const [before, rows] = await Promise.all([
    fromDate
      ? prisma.vendorTransaction.groupBy({
          by: ['kind'],
          where: { vendorId: id, txnDate: { lt: parseDateOnly(fromDate) } },
          _sum: { amount: true },
        })
      : Promise.resolve([]),
    prisma.vendorTransaction.findMany({
      where: { vendorId: id, ...(fromDate || toDate ? { txnDate: range } : {}) },
      orderBy: [{ txnDate: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const ledger = buildVendorLedger(
    vendor.openingBalance,
    before.map((b) => ({ kind: b.kind, amount: dec(b._sum.amount ?? 0) })),
    rows.map((r) => ({
      id: r.id,
      txnDate: formatDateOnly(r.txnDate),
      kind: r.kind,
      amount: dec(r.amount),
      paymentMode: r.kind === 'payment' ? r.paymentMode : null,
      reference: r.reference,
      description: r.description,
    }))
  );
  return { vendor, fromDate: fromDate ?? null, toDate: toDate ?? null, ...ledger };
}
