import type { Vendor } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { dec } from '../../lib/loan-helper.js';
import { formatDateOnly, parseDateOnly } from '../../lib/loan-dates.js';
import { AppError } from '../../shared/errors.js';
import { assertDayOpen } from '../accounts/accounts.service.js';
import { buildVendorLedger, vendorBalance } from './vendor-ledger.js';

/*
 * Vendors and their bills / payments. Cash payments come out of the drawer and show in the
 * day book (accounts module); bank and UPI payments do not touch the drawer.
 * Income / expense entries are not posted to the GL in this app, so vendor entries are not either.
 */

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
  // Cash payments change the drawer, so the day must still be open.
  if (kind === 'payment' && paymentMode === 'cash') {
    await assertDayOpen(v.branchId, input.txnDate);
  }
  const row = await prisma.vendorTransaction.create({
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
  return {
    id: row.id,
    kind: row.kind,
    amount: dec(row.amount),
    paymentMode: row.paymentMode,
    txnDate: formatDateOnly(row.txnDate),
    vendor: await getVendor(id),
  };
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
