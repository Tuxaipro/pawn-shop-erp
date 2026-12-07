import { Prisma } from '@prisma/client';
import { logAudit } from '../../lib/audit.service.js';
import { aadhaarColumns } from '../../lib/crypto.js';
import { commodityFromId, commodityToId, ensureCommodityIdCache, getInterestRate } from '../../lib/interest.js';
import { computeRenewalDate, formatDateOnly, parseDateOnly, todayInIndia } from '../../lib/loan-dates.js';
import { prisma } from '../../lib/prisma.js';
import { round2 } from '../../lib/valuation.js';
import { AppError } from '../../shared/errors.js';
import { getNextCustomerId } from '../customers/customer.service.js';
import { conditionFromCode, customerTypeFromCode } from '../loans/loan.constants.js';
import { parseImportFile, type RawRow } from './import-parse.js';
import {
  TEMPLATES,
  missingColumns,
  validateRows,
  type ImportContext,
  type ImportEntity,
  type ValidBankDeposit,
  type ValidCustomer,
  type ValidLoan,
  type ValidPartPayment,
} from './import-validate.js';

const CHUNK = 200;

function chunks<T>(arr: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

const n = (v: Prisma.Decimal | number | bigint | null | undefined) => (v == null ? 0 : Number(v));

// ─── lookup context ────────────────────────────────────────────────────────

async function buildContext(entity: ImportEntity, branchId: number): Promise<ImportContext> {
  await ensureCommodityIdCache();
  const ctx: ImportContext = {
    today: todayInIndia(),
    customerMobileName: new Set(),
    customerLegacyRefs: new Set(),
    customerNumbers: new Set(),
    customerByRef: new Map(),
    existingReceipts: new Set(),
    masters: [],
    purities: [],
    loansByReceipt: new Map(),
  };

  if (entity === 'customers' || entity === 'loans') {
    const customers = await prisma.customer.findMany({
      where: { isDeleted: false },
      select: { id: true, customerId: true, legacyRef: true, name: true, mobileNo: true },
    });
    for (const c of customers) {
      const mobile = c.mobileNo.replace(/\D/g, '').slice(-10);
      if (mobile) ctx.customerMobileName.add(`${mobile}|${c.name.trim().toLowerCase().replace(/\s+/g, ' ')}`);
      ctx.customerNumbers.add(Number(c.customerId));
      ctx.customerByRef.set(String(c.customerId), Number(c.id));
    }
    // legacy refs win over customer numbers when both match
    for (const c of customers) {
      if (c.legacyRef) {
        ctx.customerLegacyRefs.add(c.legacyRef.toLowerCase());
        ctx.customerByRef.set(c.legacyRef.toLowerCase(), Number(c.id));
      }
    }
  }

  if (entity === 'loans') {
    const [loans, items, purities] = await Promise.all([
      prisma.loan.findMany({ where: { branchId }, select: { invoiceNo: true } }),
      prisma.commoditySubItem.findMany({
        where: { isDeleted: false, subCategory: { isDeleted: false } },
        select: { id: true, nameEn: true, commodityTypeId: true, subCategory: { select: { id: true, nameEn: true } } },
      }),
      prisma.purity.findMany({ select: { id: true, nameEng: true } }),
    ]);
    loans.forEach((l) => ctx.existingReceipts.add(Number(l.invoiceNo)));
    ctx.masters = items.map((i) => ({
      commodity: commodityFromId(i.commodityTypeId),
      subCategoryId: i.subCategory.id,
      subCategoryName: i.subCategory.nameEn,
      itemId: Number(i.id),
      itemName: i.nameEn,
    }));
    ctx.purities = purities.map((p) => ({ id: p.id, name: p.nameEng }));
  }

  if (entity === 'part_payments' || entity === 'bank_deposits') {
    const loans = await prisma.loan.findMany({
      where: { branchId },
      select: { id: true, invoiceNo: true, customerId: true, loanDate: true, loanAmount: true, isSettled: true },
    });
    for (const l of loans) {
      ctx.loansByReceipt.set(Number(l.invoiceNo), {
        id: Number(l.id),
        customerId: Number(l.customerId),
        loanDate: formatDateOnly(l.loanDate),
        loanAmount: n(l.loanAmount),
        isSettled: l.isSettled,
      });
    }
  }
  return ctx;
}

// ─── stage (upload + validate) ─────────────────────────────────────────────

export async function stageImport(params: {
  entity: ImportEntity;
  branchId: number;
  userId: number;
  fileName: string;
  buffer: Buffer;
}) {
  const rows = await parseImportFile(params.buffer, params.fileName);
  if (rows.length === 0) throw new AppError(422, 'VALIDATION_ERROR', 'The file has no data rows');
  const missing = missingColumns(params.entity, rows);
  if (missing.length) {
    throw new AppError(422, 'VALIDATION_ERROR', `Missing columns: ${missing.join(', ')}. Download the template to see the expected headers.`);
  }

  const ctx = await buildContext(params.entity, params.branchId);
  const { results } = validateRows(params.entity, rows, ctx);
  const errorRows = results.filter((r) => r.errors.length > 0).length;

  const batch = await prisma.importBatch.create({
    data: {
      branchId: params.branchId,
      source: params.fileName.toLowerCase().endsWith('.xlsx') ? 'xlsx' : 'csv',
      entity: params.entity,
      fileName: params.fileName.slice(0, 255),
      status: 'staged',
      totalRows: rows.length,
      validRows: rows.length - errorRows,
      errorRows,
      startedBy: params.userId,
    },
  });
  for (const part of chunks(results, 1000)) {
    await prisma.importRow.createMany({
      data: part.map((r) => ({
        batchId: batch.id,
        rowNo: r.rowNo,
        raw: rows[r.rowNo - 2] as Prisma.InputJsonValue,
        status: r.errors.length ? 'error' : 'valid',
        errors: r.errors.length ? r.errors : Prisma.JsonNull,
      })),
    });
  }
  await logAudit(params.userId, 'IMPORT_STAGE', 'import_batch', String(batch.id), {
    entity: params.entity,
    fileName: params.fileName,
    totalRows: rows.length,
    errorRows,
  });
  return getBatch(batch.id);
}

// ─── read ──────────────────────────────────────────────────────────────────

function serializeBatch(b: Prisma.ImportBatchGetPayload<{ include: { branch: { select: { name: true } } } }>) {
  return {
    id: b.id,
    branchId: b.branchId,
    branchName: b.branch.name,
    source: b.source,
    entity: b.entity,
    fileName: b.fileName,
    status: b.status,
    totalRows: b.totalRows,
    validRows: b.validRows,
    errorRows: b.errorRows,
    loadedRows: b.loadedRows,
    summary: b.summary,
    startedBy: b.startedBy,
    createdOn: b.createdOn.toISOString(),
    loadedOn: b.loadedOn?.toISOString() ?? null,
    rolledBackOn: b.rolledBackOn?.toISOString() ?? null,
  };
}

export async function listBatches(params: { branchId?: number; page: number; limit: number }) {
  const where = params.branchId ? { branchId: params.branchId } : {};
  const [rows, total] = await Promise.all([
    prisma.importBatch.findMany({
      where,
      include: { branch: { select: { name: true } } },
      orderBy: { id: 'desc' },
      skip: (params.page - 1) * params.limit,
      take: params.limit,
    }),
    prisma.importBatch.count({ where }),
  ]);
  return { items: rows.map(serializeBatch), total, page: params.page, limit: params.limit };
}

async function findBatch(id: number) {
  const b = await prisma.importBatch.findFirst({ where: { id }, include: { branch: { select: { name: true } } } });
  if (!b) throw new AppError(404, 'NOT_FOUND', 'Import not found');
  return b;
}

export async function getBatch(id: number) {
  return serializeBatch(await findBatch(id));
}

export async function listBatchRows(id: number, params: { status?: string; page: number; limit: number }) {
  await findBatch(id);
  const where = { batchId: id, ...(params.status ? { status: params.status } : {}) };
  const [rows, total] = await Promise.all([
    prisma.importRow.findMany({ where, orderBy: { rowNo: 'asc' }, skip: (params.page - 1) * params.limit, take: params.limit }),
    prisma.importRow.count({ where }),
  ]);
  return {
    items: rows.map((r) => ({
      rowNo: r.rowNo,
      status: r.status,
      errors: (r.errors as string[] | null) ?? [],
      raw: maskRaw(r.raw as RawRow),
      targetId: r.targetId,
    })),
    total,
    page: params.page,
    limit: params.limit,
  };
}

/** Never send full Aadhaar numbers back to the browser. */
function maskRaw(raw: RawRow): RawRow {
  if (!raw?.aadhaar_no) return raw;
  const d = raw.aadhaar_no.replace(/\D/g, '');
  return { ...raw, aadhaar_no: d ? `XXXX XXXX ${d.slice(-4)}` : '' };
}

/** Rows with errors as CSV (original columns + an "errors" column) so the shop can fix and re-upload. */
export async function errorRowsCsv(id: number): Promise<string> {
  const b = await findBatch(id);
  const rows = await prisma.importRow.findMany({ where: { batchId: id, status: 'error' }, orderBy: { rowNo: 'asc' } });
  const cols = TEMPLATES[b.entity as ImportEntity]?.columns ?? Object.keys((rows[0]?.raw as RawRow) ?? {});
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [[...cols, 'errors'].join(',')];
  for (const r of rows) {
    const raw = maskRaw(r.raw as RawRow);
    lines.push([...cols.map((c) => esc(raw[c] ?? '')), esc(((r.errors as string[]) ?? []).join('; '))].join(','));
  }
  return lines.join('\n') + '\n';
}

// ─── load ──────────────────────────────────────────────────────────────────

async function markLoaded(batchId: number, rowNos: number[], targetId: string) {
  await prisma.importRow.updateMany({ where: { batchId, rowNo: { in: rowNos } }, data: { status: 'loaded', targetId } });
}

async function loadCustomers(batchId: number, records: Map<number, ValidCustomer>, userId: number) {
  let next = await getNextCustomerId();
  const taken = new Set([...records.values()].map((c) => c.customerNo).filter((x): x is number => x != null));
  const entries = [...records.entries()].map(([rowNo, c]) => {
    let customerId = c.customerNo;
    if (customerId == null) {
      while (taken.has(next)) next++;
      customerId = next++;
    }
    return { rowNo, customerId, c };
  });
  for (const part of chunks(entries)) {
    const created = await prisma.customer.createManyAndReturn({
      data: part.map(({ customerId, c }) => ({
        customerId: BigInt(customerId),
        legacyRef: c.legacyRef || null,
        name: c.name,
        fatherHusbandName: c.fatherHusbandName,
        address1: c.address1,
        address2: c.address2,
        city: c.city,
        state: c.state,
        pinCode: c.pinCode,
        mobileNo: c.mobileNo,
        whatsappNo: c.whatsappNo,
        ...aadhaarColumns(c.aadhaarNo),
        panNo: c.panNo,
        occupation: c.occupation,
        nomineeName: c.nomineeName,
        nomineeRelation: c.nomineeRelation,
        createdBy: BigInt(userId),
        updatedBy: BigInt(userId),
      })),
      select: { id: true, customerId: true },
    });
    const byNo = new Map(created.map((r) => [Number(r.customerId), r.id]));
    for (const { rowNo, customerId } of part) {
      const id = byNo.get(customerId);
      if (id != null) await markLoaded(batchId, [rowNo], String(id));
    }
  }
  return entries.length;
}

async function loadLoans(batchId: number, branchId: number, records: Map<number, ValidLoan>, userId: number) {
  const rateCache = new Map<string, Awaited<ReturnType<typeof getInterestRate>>>();
  let count = 0;
  for (const part of chunks([...records.values()], 100)) {
    const prepared = [];
    for (const l of part) {
      let rate = l.interestRate;
      let method: 'flat' | 'reducing' = 'flat';
      let penal = 0;
      if (rate == null) {
        const k = `${l.commodity}|${Math.floor(l.loanAmount)}`;
        if (!rateCache.has(k)) rateCache.set(k, await getInterestRate(l.loanAmount, l.commodity, 'general', branchId));
        const r = rateCache.get(k)!;
        rate = r.interestRate;
        method = r.scheme.method;
        penal = r.scheme.penalRatePerMonth;
      }
      const loanDate = parseDateOnly(l.loanDate);
      const { renewalDate, deadLineMonth } = computeRenewalDate(loanDate, l.loanCondition, l.months ?? undefined, l.months ? 2 : undefined);
      const netWeight = Math.round(l.items.reduce((s, i) => s + i.netWeight, 0) * 1000) / 1000;
      prepared.push({ l, rate, method, penal, loanDate, renewalDate, deadLineMonth, netWeight });
    }
    const created = await prisma.$transaction(
      prepared.map(({ l, rate, method, penal, loanDate, renewalDate, deadLineMonth, netWeight }) =>
        prisma.loan.create({
          data: {
            customerId: BigInt(l.customerRowId),
            invoiceNo: BigInt(l.receiptNo),
            loanDate,
            loanCondition: conditionFromCode(l.loanCondition),
            loanConditionDeadlineMonth: l.months ?? 0,
            conditionTimeType: l.months ? 2 : 0,
            loanCustomerType: customerTypeFromCode('general'),
            commodityTypeId: commodityToId(l.commodity),
            netWeightGold: l.commodity === 'gold' ? netWeight : 0,
            netWeightSilver: l.commodity === 'silver' ? netWeight : 0,
            loanAmount: l.loanAmount,
            interest: rate,
            interestMethod: method,
            penalRatePerMonth: penal,
            deadLineMonth,
            renewalDate,
            isSettled: l.closed ? 1 : 0,
            isBillSettled: l.closed ? 1 : 0,
            loanSettledDate: l.closedDate ? parseDateOnly(l.closedDate) : null,
            settledAmount: l.settledAmount,
            summary: `Imported (batch ${batchId})`,
            branchId,
            createdBy: BigInt(userId),
            updatedBy: BigInt(userId),
            items: {
              create: l.items.map((i) => ({
                itemId: BigInt(i.itemId),
                subCategoryId: i.subCategoryId,
                purityId: i.purityId,
                noOfItems: i.noOfItems,
                grossWeight: i.grossWeight,
                stoneWeight: i.stoneWeight,
                wastageWeight: i.wastageWeight,
                netWeight: i.netWeight,
              })),
            },
          },
          select: { id: true },
        })
      )
    );
    for (const [i, row] of created.entries()) {
      await markLoaded(batchId, prepared[i].l.rowNos, String(row.id));
      count += prepared[i].l.rowNos.length;
    }
  }
  return count;
}

async function loadPartPayments(batchId: number, records: Map<number, ValidPartPayment>, userId: number) {
  const entries = [...records.entries()];
  for (const part of chunks(entries)) {
    const created = await prisma.$transaction(
      part.map(([, p]) =>
        prisma.loanPartPayment.create({
          data: {
            loanId: BigInt(p.loanId),
            amount: p.amount,
            payDate: parseDateOnly(p.payDate),
            principalPart: p.principalPart,
            interestPart: p.interestPart,
            createdBy: BigInt(userId),
          },
          select: { id: true },
        })
      )
    );
    for (const [i, row] of created.entries()) await markLoaded(batchId, [part[i][0]], String(row.id));
  }
  return entries.length;
}

async function loadBankDeposits(batchId: number, records: Map<number, ValidBankDeposit>, userId: number) {
  const entries = [...records.entries()];
  for (const part of chunks(entries)) {
    const created = await prisma.$transaction(
      part.map(([, d]) =>
        prisma.bankDeposit.create({
          data: {
            loanId: BigInt(d.loanId),
            customerId: BigInt(d.customerId),
            bankName: d.bankName,
            receiptNo: d.receiptNo,
            depositAmount: d.depositAmount,
            depositDate: d.depositDate ? parseDateOnly(d.depositDate) : null,
            closingDate: d.closingDate ? parseDateOnly(d.closingDate) : null,
            isBankSettled: d.settled,
            releasedAmount: d.settled ? d.depositAmount : 0,
            createdBy: BigInt(userId),
          },
          select: { id: true },
        })
      )
    );
    for (const [i, row] of created.entries()) await markLoaded(batchId, [part[i][0]], String(row.id));
  }
  return entries.length;
}

/**
 * Load the valid rows of a staged batch. Rows are validated again against the current data first
 * (something may have changed since the upload); rows that now fail are marked as errors and skipped.
 */
export async function loadBatch(id: number, userId: number) {
  const b = await findBatch(id);
  if (b.status !== 'staged') throw new AppError(409, 'CONFLICT', `This import is already ${b.status.replace('_', ' ')}`);
  const claimed = await prisma.importBatch.updateMany({ where: { id, status: 'staged' }, data: { status: 'loading' } });
  if (claimed.count === 0) throw new AppError(409, 'CONFLICT', 'This import is already being loaded');

  try {
    const entity = b.entity as ImportEntity;
    const rows = await prisma.importRow.findMany({ where: { batchId: id }, orderBy: { rowNo: 'asc' } });
    const raw = rows.map((r) => r.raw as RawRow);
    const ctx = await buildContext(entity, b.branchId);
    const out = validateRows(entity, raw, ctx);

    // refresh row statuses from the second validation
    const nowErrors = out.results.filter((r) => r.errors.length > 0);
    for (const r of nowErrors) {
      await prisma.importRow.updateMany({ where: { batchId: id, rowNo: r.rowNo }, data: { status: 'error', errors: r.errors } });
    }

    let loaded = 0;
    if (entity === 'customers') loaded = await loadCustomers(id, out.records as Map<number, ValidCustomer>, userId);
    if (entity === 'loans') loaded = await loadLoans(id, b.branchId, out.records as Map<number, ValidLoan>, userId);
    if (entity === 'part_payments') loaded = await loadPartPayments(id, out.records as Map<number, ValidPartPayment>, userId);
    if (entity === 'bank_deposits') loaded = await loadBankDeposits(id, out.records as Map<number, ValidBankDeposit>, userId);

    const summary = await reconcile(id);
    await prisma.importBatch.update({
      where: { id },
      data: {
        status: 'loaded',
        loadedRows: loaded,
        errorRows: nowErrors.length,
        validRows: b.totalRows - nowErrors.length,
        loadedOn: new Date(),
        summary: summary as Prisma.InputJsonValue,
      },
    });
    await logAudit(userId, 'IMPORT_LOAD', 'import_batch', String(id), { entity, loaded, skipped: nowErrors.length });
  } catch (e) {
    // anything already written stays recorded against its rows, so it can be rolled back
    const loadedCount = await prisma.importRow.count({ where: { batchId: id, status: 'loaded' } });
    await prisma.importBatch.update({
      where: { id },
      data: { status: loadedCount ? 'partly_loaded' : 'staged', loadedRows: loadedCount, loadedOn: loadedCount ? new Date() : null },
    });
    throw e;
  }
  return getBatch(id);
}

// ─── reconciliation ────────────────────────────────────────────────────────

async function targetIds(batchId: number): Promise<bigint[]> {
  const rows = await prisma.importRow.findMany({
    where: { batchId, status: 'loaded', targetId: { not: null } },
    select: { targetId: true },
    distinct: ['targetId'],
  });
  return rows.map((r) => BigInt(r.targetId!));
}

/** Totals of what this batch loaded, to compare with the old software's reports. */
export async function reconcile(batchId: number) {
  const b = await prisma.importBatch.findFirst({ where: { id: batchId } });
  if (!b) throw new AppError(404, 'NOT_FOUND', 'Import not found');
  const ids = await targetIds(batchId);

  if (b.entity === 'customers') {
    return { customers: ids.length };
  }
  if (b.entity === 'loans') {
    const loans = await prisma.loan.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        isSettled: true,
        loanAmount: true,
        netWeightGold: true,
        netWeightSilver: true,
        _count: { select: { items: true } },
      },
    });
    const open = loans.filter((l) => l.isSettled === 0);
    const principalPaid = await prisma.loanPartPayment.groupBy({
      by: ['loanId'],
      where: { loanId: { in: open.map((l) => l.id) } },
      _sum: { principalPart: true },
    });
    const paid = principalPaid.reduce((s, p) => s + n(p._sum.principalPart), 0);
    return {
      loans: loans.length,
      openLoans: open.length,
      closedLoans: loans.length - open.length,
      items: loans.reduce((s, l) => s + l._count.items, 0),
      principalLent: round2(loans.reduce((s, l) => s + n(l.loanAmount), 0)),
      principalOutstanding: round2(open.reduce((s, l) => s + n(l.loanAmount), 0) - paid),
      goldWeightOpen: Math.round(open.reduce((s, l) => s + n(l.netWeightGold), 0) * 1000) / 1000,
      silverWeightOpen: Math.round(open.reduce((s, l) => s + n(l.netWeightSilver), 0) * 1000) / 1000,
    };
  }
  if (b.entity === 'part_payments') {
    const agg = await prisma.loanPartPayment.aggregate({
      where: { id: { in: ids } },
      _count: { _all: true },
      _sum: { amount: true, principalPart: true, interestPart: true },
    });
    return {
      payments: agg._count._all,
      amount: round2(n(agg._sum.amount)),
      principal: round2(n(agg._sum.principalPart)),
      interest: round2(n(agg._sum.interestPart)),
    };
  }
  const deps = await prisma.bankDeposit.findMany({
    where: { id: { in: ids } },
    select: { isBankSettled: true, depositAmount: true },
  });
  const openDeps = deps.filter((d) => !d.isBankSettled);
  return {
    deposits: deps.length,
    openRepledges: openDeps.length,
    openRepledgeAmount: round2(openDeps.reduce((s, d) => s + n(d.depositAmount), 0)),
    totalDeposited: round2(deps.reduce((s, d) => s + n(d.depositAmount), 0)),
  };
}

// ─── rollback ──────────────────────────────────────────────────────────────

/**
 * Remove everything this batch loaded. Refused when anything was built on top of it since
 * (loans on imported customers, payments on imported loans, edits after the import...):
 * roll back the later imports first, or correct the records by hand.
 */
export async function rollbackBatch(id: number, userId: number) {
  const b = await findBatch(id);
  if (b.status !== 'loaded' && b.status !== 'partly_loaded') {
    throw new AppError(409, 'CONFLICT', 'Only a loaded import can be rolled back');
  }
  const ids = await targetIds(id);
  const loadedOn = b.loadedOn ?? new Date();
  const editedAfter = new Date(loadedOn.getTime() + 60_000);

  await prisma.$transaction(async (tx) => {
    if (b.entity === 'customers') {
      const used = await tx.loan.count({ where: { customerId: { in: ids } } });
      const deps = await tx.bankDeposit.count({ where: { customerId: { in: ids } } });
      const kyc = await tx.customerKycDocument.count({ where: { customerId: { in: ids } } });
      if (used || deps || kyc) {
        throw new AppError(409, 'CONFLICT', `Cannot roll back: ${used} loan(s), ${deps} bank deposit(s) and ${kyc} KYC document(s) now belong to these customers. Roll back the loan import first.`);
      }
      const edited = await tx.customer.count({ where: { id: { in: ids }, updatedOn: { gt: editedAfter } } });
      if (edited) throw new AppError(409, 'CONFLICT', `Cannot roll back: ${edited} imported customer(s) were edited after the import`);
      await tx.customerActivity.deleteMany({ where: { customerId: { in: ids } } });
      await tx.customer.deleteMany({ where: { id: { in: ids } } });
    } else if (b.entity === 'loans') {
      const [pp, bd, tu, an] = await Promise.all([
        tx.loanPartPayment.count({ where: { loanId: { in: ids } } }),
        tx.bankDeposit.count({ where: { loanId: { in: ids } } }),
        tx.loanTopUp.count({ where: { loanId: { in: ids } } }),
        tx.auctionNotice.count({ where: { loanId: { in: ids } } }),
      ]);
      if (pp || bd || tu || an) {
        throw new AppError(409, 'CONFLICT', `Cannot roll back: these loans now have ${pp} part payment(s), ${bd} bank deposit(s), ${tu} renewal or closing record(s) and ${an} auction notice(s). Roll those back or remove them first.`);
      }
      const edited = await tx.loan.count({ where: { id: { in: ids }, updatedOn: { gt: editedAfter } } });
      if (edited) throw new AppError(409, 'CONFLICT', `Cannot roll back: ${edited} imported loan(s) were changed after the import (closed, renewed or edited)`);
      await tx.loan.deleteMany({ where: { id: { in: ids } } }); // items cascade
    } else if (b.entity === 'part_payments') {
      await tx.loanPartPayment.deleteMany({ where: { id: { in: ids } } });
    } else {
      const batched = await tx.bankDeposit.count({ where: { id: { in: ids }, batchId: { not: null } } });
      if (batched) throw new AppError(409, 'CONFLICT', `Cannot roll back: ${batched} deposit(s) were added to a bank pledge batch`);
      await tx.bankDeposit.deleteMany({ where: { id: { in: ids } } });
    }
    await tx.importRow.updateMany({ where: { batchId: id, status: 'loaded' }, data: { status: 'rolled_back' } });
    await tx.importBatch.update({ where: { id }, data: { status: 'rolled_back', rolledBackOn: new Date() } });
  });
  await logAudit(userId, 'IMPORT_ROLLBACK', 'import_batch', String(id), { entity: b.entity, records: ids.length });
  return getBatch(id);
}

/** Discard a staged batch that will not be loaded. */
export async function discardBatch(id: number) {
  const b = await findBatch(id);
  if (b.status !== 'staged') throw new AppError(409, 'CONFLICT', 'Only a staged import can be discarded');
  await prisma.importBatch.delete({ where: { id } });
}
