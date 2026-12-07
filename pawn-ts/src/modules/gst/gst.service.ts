import { Prisma } from '@prisma/client';
import { computeInvoice, DEFAULT_TAX_CODES, financialYear, GST_STATES, invoiceNumber, isValidGstin } from '../../lib/gst.js';
import { dec } from '../../lib/loan-helper.js';
import { formatDateOnly, parseDateOnly } from '../../lib/loan-dates.js';
import { prisma } from '../../lib/prisma.js';
import { requireTenantId } from '../../lib/tenant-context.js';
import { AppError } from '../../shared/errors.js';
import { settingsRow } from '../settings/organization.service.js';

// ─── Settings and tax codes ─────────────────────────────────────────────────

export async function getGstSettings(branchId: number) {
  const [org, branch] = await Promise.all([
    settingsRow(),
    prisma.branch.findUnique({ where: { id: branchId }, select: { gstin: true, gstStateCode: true, name: true, code: true } }),
  ]);
  return {
    enabled: org.gstEnabled,
    branch: { id: branchId, name: branch?.name ?? '', gstin: branch?.gstin ?? '', stateCode: branch?.gstStateCode ?? '' },
    states: Object.entries(GST_STATES).map(([code, name]) => ({ code, name })),
  };
}

export async function updateGstSettings(branchId: number, input: { enabled?: boolean; gstin?: string; stateCode?: string }) {
  if (input.gstin) {
    const g = input.gstin.trim().toUpperCase();
    if (!isValidGstin(g)) throw new AppError(422, 'BAD_GSTIN', 'This GSTIN is not valid. Check the 15 characters.');
    input.gstin = g;
    input.stateCode = g.slice(0, 2);
  }
  if (input.stateCode && !GST_STATES[input.stateCode]) throw new AppError(422, 'BAD_STATE', 'Unknown GST state code');
  await settingsRow();
  if (input.enabled !== undefined) {
    if (input.enabled) {
      const b = await prisma.branch.findUnique({ where: { id: branchId }, select: { gstin: true } });
      if (!input.gstin && !b?.gstin) throw new AppError(422, 'GSTIN_REQUIRED', 'Enter the branch GSTIN before turning GST invoices on');
    }
    await prisma.organizationSettings.update({ where: { tenantId: requireTenantId() }, data: { gstEnabled: input.enabled } });
  }
  if (input.gstin !== undefined || input.stateCode !== undefined) {
    await prisma.branch.update({
      where: { id: branchId },
      data: {
        ...(input.gstin !== undefined ? { gstin: input.gstin || null } : {}),
        ...(input.stateCode !== undefined ? { gstStateCode: input.stateCode || null } : {}),
      },
    });
  }
  await ensureTaxCodes();
  return getGstSettings(branchId);
}

/** Adds the default tax codes once (idempotent; edits are kept). */
export async function ensureTaxCodes() {
  const have = new Set((await prisma.taxCode.findMany({ select: { code: true } })).map((t) => t.code));
  for (const t of DEFAULT_TAX_CODES) {
    if (have.has(t.code)) continue;
    await prisma.taxCode.create({ data: { ...t } });
  }
}

export async function listTaxCodes() {
  await ensureTaxCodes();
  const rows = await prisma.taxCode.findMany({ orderBy: { id: 'asc' } });
  return rows.map((t) => ({ id: t.id, code: t.code, name: t.name, hsnSac: t.hsnSac, ratePercent: dec(t.ratePercent), exempt: t.exempt, kind: t.kind, isActive: t.isActive }));
}

export async function saveTaxCode(input: {
  id?: number;
  code: string;
  name: string;
  hsnSac: string;
  ratePercent: number;
  exempt: boolean;
  kind: 'goods' | 'service';
  isActive: boolean;
}) {
  const data = { ...input, code: input.code.toUpperCase(), ratePercent: input.exempt ? 0 : input.ratePercent };
  delete (data as { id?: number }).id;
  try {
    if (input.id) await prisma.taxCode.update({ where: { id: input.id }, data });
    else await prisma.taxCode.create({ data });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new AppError(409, 'DUPLICATE', 'This code already exists');
    throw e;
  }
  return listTaxCodes();
}

// ─── Invoices ───────────────────────────────────────────────────────────────

export interface InvoiceInput {
  branchId: number;
  invoiceDate: string;
  buyerName: string;
  buyerGstin?: string | null;
  buyerAddress?: string;
  /** 2-digit state code; default: the buyer's GSTIN state, else the branch state */
  placeOfSupply?: string | null;
  /** Amounts entered include GST */
  inclusive?: boolean;
  loanId?: number | null;
  auctionId?: number | null;
  lines: { taxCodeId: number; description?: string; qty?: number; unit?: string; amount: number }[];
}

export async function createInvoice(input: InvoiceInput, userId: number) {
  const org = await settingsRow();
  if (!org.gstEnabled) throw new AppError(409, 'GST_OFF', 'GST invoices are turned off. Turn them on in Settings → GST & Tally.');
  const branch = await prisma.branch.findUnique({ where: { id: input.branchId } });
  if (!branch?.gstin || !branch.gstStateCode) throw new AppError(422, 'GSTIN_REQUIRED', 'Enter this branch GSTIN in Settings → GST & Tally');
  let buyerGstin = input.buyerGstin?.trim().toUpperCase() || null;
  if (buyerGstin && !isValidGstin(buyerGstin)) throw new AppError(422, 'BAD_GSTIN', "The buyer's GSTIN is not valid");
  const placeOfSupply = input.placeOfSupply || (buyerGstin ? buyerGstin.slice(0, 2) : branch.gstStateCode);
  if (!GST_STATES[placeOfSupply]) throw new AppError(422, 'BAD_STATE', 'Unknown place of supply');

  const codes = await prisma.taxCode.findMany({ where: { id: { in: input.lines.map((l) => l.taxCodeId) } } });
  const byId = new Map(codes.map((c) => [c.id, c]));
  const lines = input.lines.map((l) => {
    const c = byId.get(l.taxCodeId);
    if (!c || !c.isActive) throw new AppError(422, 'BAD_TAX_CODE', 'Choose a tax code for every line');
    return {
      taxCodeId: c.id,
      description: (l.description?.trim() || c.name).slice(0, 300),
      hsnSac: c.hsnSac,
      qty: l.qty ?? 1,
      unit: l.unit ?? (c.kind === 'goods' ? 'GMS' : 'NOS'),
      amount: l.amount,
      ratePercent: dec(c.ratePercent),
      exempt: c.exempt,
    };
  });
  const calc = computeInvoice(lines, branch.gstStateCode, placeOfSupply, input.inclusive ?? false);
  const date = parseDateOnly(input.invoiceDate);
  const fy = financialYear(date);
  if (input.loanId) {
    const loan = await prisma.loan.findFirst({ where: { id: BigInt(input.loanId), branchId: input.branchId }, select: { id: true } });
    if (!loan) throw new AppError(404, 'NOT_FOUND', 'Loan not found in this branch');
  }

  // Number in the same transaction; a clash (two counters at once) is retried.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const row = await prisma.$transaction(async (tx) => {
        const last = await tx.taxInvoice.findFirst({
          where: { branchId: input.branchId, fy },
          orderBy: { seq: 'desc' },
          select: { seq: true },
        });
        const seq = (last?.seq ?? 0) + 1;
        return tx.taxInvoice.create({
          data: {
            branchId: input.branchId,
            invoiceNo: invoiceNumber(branch.code, fy, seq),
            fy,
            seq,
            invoiceDate: date,
            buyerName: input.buyerName.trim(),
            buyerGstin,
            buyerAddress: input.buyerAddress?.trim() ?? '',
            placeOfSupply,
            supplyType: calc.supplyType,
            taxable: calc.taxable,
            cgst: calc.cgst,
            sgst: calc.sgst,
            igst: calc.igst,
            exemptAmount: calc.exemptAmount,
            roundOff: calc.roundOff,
            total: calc.total,
            loanId: input.loanId ? BigInt(input.loanId) : null,
            auctionId: input.auctionId ? BigInt(input.auctionId) : null,
            createdBy: userId,
            lines: {
              create: calc.lines.map((l) => ({
                taxCodeId: l.taxCodeId ?? null,
                description: l.description,
                hsnSac: l.hsnSac,
                qty: l.qty ?? 1,
                unit: l.unit ?? 'NOS',
                taxable: l.taxable,
                ratePercent: l.exempt ? 0 : l.ratePercent,
                exempt: !!l.exempt,
                cgst: l.cgst,
                sgst: l.sgst,
                igst: l.igst,
              })),
            },
          },
        });
      });
      return getInvoice(row.id, input.branchId);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && attempt < 2) continue;
      throw e;
    }
  }
  throw new AppError(409, 'BUSY', 'Try again');
}

export async function getInvoice(id: number, branchId: number) {
  const row = await prisma.taxInvoice.findFirst({
    where: { id, branchId },
    include: { lines: { orderBy: { id: 'asc' } }, branch: true, loan: { select: { invoiceNo: true } } },
  });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
  const org = await settingsRow();
  return {
    id: row.id,
    invoiceNo: row.invoiceNo,
    fy: row.fy,
    invoiceDate: formatDateOnly(row.invoiceDate),
    status: row.status,
    cancelReason: row.cancelReason,
    seller: {
      name: org.companyName || row.branch.name,
      branch: row.branch.name,
      address: row.branch.address,
      gstin: row.branch.gstin,
      stateCode: row.branch.gstStateCode,
      state: GST_STATES[row.branch.gstStateCode ?? ''] ?? '',
      phone: row.branch.phone,
    },
    buyer: { name: row.buyerName, gstin: row.buyerGstin, address: row.buyerAddress },
    placeOfSupply: row.placeOfSupply,
    placeOfSupplyName: GST_STATES[row.placeOfSupply] ?? '',
    supplyType: row.supplyType,
    receiptNo: row.loan ? Number(row.loan.invoiceNo) : null,
    lines: row.lines.map((l) => ({
      description: l.description,
      hsnSac: l.hsnSac,
      qty: dec(l.qty),
      unit: l.unit,
      taxable: dec(l.taxable),
      ratePercent: dec(l.ratePercent),
      exempt: l.exempt,
      cgst: dec(l.cgst),
      sgst: dec(l.sgst),
      igst: dec(l.igst),
    })),
    taxable: dec(row.taxable),
    exemptAmount: dec(row.exemptAmount),
    cgst: dec(row.cgst),
    sgst: dec(row.sgst),
    igst: dec(row.igst),
    roundOff: dec(row.roundOff),
    total: dec(row.total),
  };
}

export async function listInvoices(params: { branchId: number; from?: string; to?: string; page: number; limit: number }) {
  const where: Prisma.TaxInvoiceWhereInput = {
    branchId: params.branchId,
    ...(params.from || params.to
      ? { invoiceDate: { ...(params.from ? { gte: parseDateOnly(params.from) } : {}), ...(params.to ? { lte: parseDateOnly(params.to) } : {}) } }
      : {}),
  };
  const [rows, total, sums] = await Promise.all([
    prisma.taxInvoice.findMany({ where, orderBy: [{ invoiceDate: 'desc' }, { seq: 'desc' }], skip: (params.page - 1) * params.limit, take: params.limit }),
    prisma.taxInvoice.count({ where }),
    prisma.taxInvoice.aggregate({ where: { ...where, status: 'issued' }, _sum: { taxable: true, cgst: true, sgst: true, igst: true, total: true } }),
  ]);
  return {
    items: rows.map((r) => ({
      id: r.id,
      invoiceNo: r.invoiceNo,
      invoiceDate: formatDateOnly(r.invoiceDate),
      buyerName: r.buyerName,
      buyerGstin: r.buyerGstin,
      supplyType: r.supplyType,
      taxable: dec(r.taxable),
      tax: dec(r.cgst) + dec(r.sgst) + dec(r.igst),
      total: dec(r.total),
      status: r.status,
    })),
    total,
    totals: {
      taxable: dec(sums._sum.taxable ?? 0),
      cgst: dec(sums._sum.cgst ?? 0),
      sgst: dec(sums._sum.sgst ?? 0),
      igst: dec(sums._sum.igst ?? 0),
      total: dec(sums._sum.total ?? 0),
    },
  };
}

/** Invoices are never deleted or renumbered: a mistake is cancelled with a reason. */
export async function cancelInvoice(id: number, branchId: number, reason: string) {
  const row = await prisma.taxInvoice.findFirst({ where: { id, branchId } });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
  if (row.status === 'cancelled') return getInvoice(id, branchId);
  await prisma.taxInvoice.update({ where: { id }, data: { status: 'cancelled', cancelReason: reason } });
  return getInvoice(id, branchId);
}

/** Prefill an invoice from an auction sale. */
export async function prefillFromAuction(auctionId: number, branchId: number) {
  const a = await prisma.auctionNotice.findFirst({
    where: { id: BigInt(auctionId), loan: { branchId } },
    include: { loan: { select: { id: true, netWeightGold: true, netWeightSilver: true, invoiceNo: true } } },
  });
  if (!a) throw new AppError(404, 'NOT_FOUND', 'Auction not found');
  await ensureTaxCodes();
  const gold = dec(a.loan.netWeightGold) > 0;
  const code = await prisma.taxCode.findFirst({ where: { code: gold ? 'AUCTION_GOLD' : 'AUCTION_SILVER' } });
  return {
    buyerName: a.buyerName ?? '',
    loanId: Number(a.loan.id),
    auctionId,
    inclusive: true,
    lines: [
      {
        taxCodeId: code?.id ?? null,
        description: `${gold ? 'Gold ornaments' : 'Silver articles'} — receipt ${a.loan.invoiceNo}`,
        qty: gold ? dec(a.loan.netWeightGold) : dec(a.loan.netWeightSilver),
        unit: 'GMS',
        amount: a.saleAmount == null ? 0 : dec(a.saleAmount),
      },
    ],
  };
}

// ─── GSTR-1 data for the accountant ─────────────────────────────────────────

export async function gstr1(branchId: number, month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new AppError(422, 'VALIDATION_ERROR', 'Month must be YYYY-MM');
  const from = parseDateOnly(`${month}-01`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const invoices = await prisma.taxInvoice.findMany({
    where: { branchId, invoiceDate: { gte: from, lt: to } },
    include: { lines: true },
    orderBy: { seq: 'asc' },
  });
  const issued = invoices.filter((i) => i.status === 'issued');
  const r2 = (n: number) => Math.round(n * 100) / 100;

  const b2b = issued
    .filter((i) => i.buyerGstin)
    .flatMap((i) => {
      const byRate = new Map<number, { taxable: number; cgst: number; sgst: number; igst: number }>();
      for (const l of i.lines.filter((x) => !x.exempt)) {
        const k = dec(l.ratePercent);
        const v = byRate.get(k) ?? { taxable: 0, cgst: 0, sgst: 0, igst: 0 };
        v.taxable += dec(l.taxable);
        v.cgst += dec(l.cgst);
        v.sgst += dec(l.sgst);
        v.igst += dec(l.igst);
        byRate.set(k, v);
      }
      return [...byRate.entries()].map(([rate, v]) => ({
        gstin: i.buyerGstin!,
        buyerName: i.buyerName,
        invoiceNo: i.invoiceNo,
        invoiceDate: formatDateOnly(i.invoiceDate),
        invoiceValue: dec(i.total),
        placeOfSupply: i.placeOfSupply,
        rate,
        taxable: r2(v.taxable),
        cgst: r2(v.cgst),
        sgst: r2(v.sgst),
        igst: r2(v.igst),
      }));
    });

  const b2csMap = new Map<string, { placeOfSupply: string; rate: number; supplyType: string; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const i of issued.filter((x) => !x.buyerGstin)) {
    for (const l of i.lines.filter((x) => !x.exempt)) {
      const k = `${i.placeOfSupply}|${dec(l.ratePercent)}`;
      const v = b2csMap.get(k) ?? { placeOfSupply: i.placeOfSupply, rate: dec(l.ratePercent), supplyType: i.supplyType, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
      v.taxable += dec(l.taxable);
      v.cgst += dec(l.cgst);
      v.sgst += dec(l.sgst);
      v.igst += dec(l.igst);
      b2csMap.set(k, v);
    }
  }
  const b2cs = [...b2csMap.values()].map((v) => ({ ...v, taxable: r2(v.taxable), cgst: r2(v.cgst), sgst: r2(v.sgst), igst: r2(v.igst) }));

  const hsnMap = new Map<string, { hsnSac: string; unit: string; qty: number; rate: number; taxable: number; cgst: number; sgst: number; igst: number; total: number }>();
  for (const i of issued) {
    for (const l of i.lines) {
      const k = `${l.hsnSac}|${dec(l.ratePercent)}|${l.unit}`;
      const v = hsnMap.get(k) ?? { hsnSac: l.hsnSac, unit: l.unit, qty: 0, rate: dec(l.ratePercent), taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
      v.qty += dec(l.qty);
      v.taxable += dec(l.taxable);
      v.cgst += dec(l.cgst);
      v.sgst += dec(l.sgst);
      v.igst += dec(l.igst);
      v.total += dec(l.taxable) + dec(l.cgst) + dec(l.sgst) + dec(l.igst);
      hsnMap.set(k, v);
    }
  }
  const hsn = [...hsnMap.values()].map((v) => ({ ...v, qty: Math.round(v.qty * 1000) / 1000, taxable: r2(v.taxable), cgst: r2(v.cgst), sgst: r2(v.sgst), igst: r2(v.igst), total: r2(v.total) }));

  const exempt = r2(issued.reduce((s, i) => s + dec(i.exemptAmount), 0));
  const docs = {
    from: invoices[0]?.invoiceNo ?? null,
    to: invoices[invoices.length - 1]?.invoiceNo ?? null,
    total: invoices.length,
    cancelled: invoices.length - issued.length,
  };
  return { month, b2b, b2cs, hsn, exempt, docs };
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return '';
  const cols = Object.keys(rows[0]!);
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    // Neutralise spreadsheet formulas in text cells.
    const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}
