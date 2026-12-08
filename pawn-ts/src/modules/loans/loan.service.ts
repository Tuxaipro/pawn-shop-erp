import { Prisma } from '@prisma/client';
import { serializeRisk } from '../risk/risk.service.js';
import { prisma } from '../../lib/prisma.js';
import {
  commodityLabel,
  commodityFromId,
  commodityToId,
  getInterestRate,
  type CommodityCode,
  type CustomerTypeCode,
} from '../../lib/interest.js';
import { computeRenewalDate, formatDateOnly, parseDateOnly, todayInIndia } from '../../lib/loan-dates.js';
import { isQrCodesEnabled } from '../../lib/loan-item-qr.js';
import { ensurePacket } from '../vault/vault.service.js';
import { assertSecurityPin } from '../../lib/security.js';
import { assertLoanInBranch } from '../../lib/branch.js';
import { AppError } from '../../shared/errors.js';
import { advanceInterestFor } from '../../lib/interest-engine.js';
import { buildLoanInterestCalc } from '../../lib/loan-helper.js';
import { buildLoanItemPhotoKey, deleteFile, getFileUrl, saveFile } from '../../lib/storage.js';
import { requireTenantId } from '../../lib/tenant-context.js';
import { round2 } from '../../lib/valuation.js';
import { notifyLoanEvent } from '../notifications/notification-events.js';
import { assertPinUnlessApproved, requireApproval } from '../approvals/approval.service.js';
import type { ApprovalCtx } from '../approvals/approval-rules.js';
import {
  enforceLendingRules,
  itemValuationColumns,
  loanApprovalChecks,
  loanValuationColumns,
  valueLoan,
  type LoanValuation,
} from './loan-valuation.js';
import {
  SETTLEMENT_LABELS,
  conditionFromCode,
  conditionToCode,
  customerTypeFromCode,
  customerTypeToCode,
} from './loan.constants.js';
import { getOrganizationSettings } from '../settings/organization.service.js';
import type { CreateLoanInput, LoanItemInput, UpdateLoanInput, ValuationInput } from './loan.schema.js';
import { SILVER_PURITY_ID } from './loan.schema.js';

function normalizeItemPurity(purityId: number, commodityType: CommodityCode) {
  return commodityType === 'silver' ? SILVER_PURITY_ID : purityId;
}

function dec(v: Prisma.Decimal | number | bigint): number {
  return Number(v);
}

async function buildLoanHistory(oldLoanIdCsv: string, branchId: number) {
  const ids = oldLoanIdCsv
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0) return [];

  const loans = await prisma.loan.findMany({
    where: { id: { in: ids.map((id) => BigInt(id)) } },
    include: { topUpDetails: { take: 1, orderBy: { createdAt: 'desc' } } },
  });

  const byId = new Map(loans.map((l) => [String(l.id), l]));
  const history: Array<{
    loanId: number;
    paidAmount: number;
    topUpAmount: number;
    settledDate: string | null;
  }> = [];

  for (const idStr of ids) {
    const prior = byId.get(idStr);
    if (!prior || prior.branchId !== branchId) continue;
    const topUp = prior.topUpDetails[0];
    if (!topUp) continue;
    history.push({
      loanId: Number(prior.id),
      paidAmount: dec(topUp.closeAmt),
      topUpAmount: dec(topUp.topupAmt),
      settledDate: prior.loanSettledDate ? formatDateOnly(prior.loanSettledDate) : null,
    });
  }

  return history;
}

function sumNetWeight(items: { netWeight: number }[], commodityType: CommodityCode) {
  const total = Math.round(items.reduce((s, i) => s + i.netWeight, 0) * 1000) / 1000;
  return commodityType === 'gold'
    ? { netWeightGold: total, netWeightSilver: 0 }
    : { netWeightGold: 0, netWeightSilver: total };
}

async function assertCustomerExists(customerId: number) {
  const c = await prisma.customer.findFirst({
    where: { id: BigInt(customerId), isDeleted: false },
  });
  if (!c) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
  return c;
}

async function assertInvoiceAvailable(
  invoiceNo: number,
  branchId: number,
  excludeLoanId?: bigint
) {
  const existing = await prisma.loan.findFirst({
    where: {
      branchId,
      invoiceNo: BigInt(invoiceNo),
      ...(excludeLoanId ? { id: { not: excludeLoanId } } : {}),
    },
  });
  return !existing;
}

async function validateItems(items: LoanItemInput[], commodityTypeId: number) {
  for (const item of items) {
    const sub = await prisma.commoditySubCategory.findFirst({
      where: {
        id: item.subCategoryId,
        commodityTypeId,
        isDeleted: false,
        status: true,
      },
    });
    if (!sub) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Invalid sub-category', {
        subCategoryId: item.subCategoryId,
      });
    }
    const subItem = await prisma.commoditySubItem.findFirst({
      where: {
        id: BigInt(item.itemId),
        subCategoryId: item.subCategoryId,
        commodityTypeId,
        isDeleted: false,
        status: true,
      },
    });
    if (!subItem) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Invalid item', { itemId: item.itemId });
    }
  }
}

async function serializeLoanItem(row: {
  id: bigint;
  subCategoryId: number;
  itemId: bigint;
  purityId: number;
  noOfItems: number;
  grossWeight: Prisma.Decimal;
  stoneWeight: Prisma.Decimal;
  wastageWeight: Prisma.Decimal;
  netWeight: Prisma.Decimal;
  rateApplied: Prisma.Decimal | null;
  itemValue: Prisma.Decimal | null;
  subCategory: { nameEn: string; nameTa: string; names?: unknown };
  item: { nameEn: string; nameTa: string; names?: unknown };
  purity: { nameTamil: string; nameEng: string; names?: unknown };
  inventoryMeta?: { itemStatus: string | null; photoUrl?: string | null } | null;
}) {
  const photo = row.inventoryMeta?.photoUrl;
  return {
    id: Number(row.id),
    subCategoryId: row.subCategoryId,
    subCategoryName: row.subCategory.nameEn,
    subCategoryNameTa: row.subCategory.nameTa,
    itemId: Number(row.itemId),
    itemName: row.item.nameEn,
    itemNameTa: row.item.nameTa,
    purityId: row.purityId,
    purityName: row.purity.nameTamil,
    purityNameEn: row.purity.nameEng,
    purityNameTa: row.purity.nameTamil,
    // Malayalam, Kannada, Telugu, Hindi names ({ ml, kn, te, hi })
    subCategoryNames: (row.subCategory.names ?? {}) as Record<string, string>,
    itemNames: (row.item.names ?? {}) as Record<string, string>,
    purityNames: (row.purity.names ?? {}) as Record<string, string>,
    noOfItems: row.noOfItems,
    grossWeight: dec(row.grossWeight),
    stoneWeight: dec(row.stoneWeight),
    wastageWeight: dec(row.wastageWeight),
    netWeight: dec(row.netWeight),
    rateApplied: row.rateApplied == null ? null : dec(row.rateApplied),
    itemValue: row.itemValue == null ? null : dec(row.itemValue),
    photoUrl: photo ? (/^(https?:)?\//.test(photo) ? photo : await getFileUrl(photo)) : null,
  };
}

function serializeCustomer(c: {
  id: bigint;
  customerId: bigint;
  name: string;
  fatherHusbandName: string;
  address1: string;
  mobileNo: string;
}) {
  return {
    id: Number(c.id),
    customerId: Number(c.customerId),
    name: c.name,
    fatherHusbandName: c.fatherHusbandName,
    address1: c.address1,
    mobileNo: c.mobileNo,
  };
}

/** Interest (and penal interest) still owed today: what is payable beyond the principal left. */
function interestDueOf(calc: ReturnType<typeof buildLoanInterestCalc>) {
  if (!calc) return 0;
  return Math.max(0, Math.round(calc.netPayable - calc.principalOutstanding));
}

export async function listLoans(params: {
  branchId: number;
  settlementStatus: number;
  fromDate?: string;
  toDate?: string;
  search?: string;
  fatherHusbandName?: string;
  invoiceNo?: number;
  due?: 'due' | 'overdue' | 'auction' | 'bank' | 'followup';
  customerId?: number;
  page: number;
  limit: number;
}) {
  const today = new Date();
  const defaultFrom = new Date(today);
  defaultFrom.setDate(defaultFrom.getDate() - 100);

  const fromDate = params.fromDate ? parseDateOnly(params.fromDate) : defaultFrom;
  const toDate = params.toDate ? parseDateOnly(params.toDate) : today;

  const where: Prisma.LoanWhereInput = {
    branchId: params.branchId,
    ...(params.invoiceNo
      ? { invoiceNo: BigInt(params.invoiceNo) }
      : { loanDate: { gte: fromDate, lte: toDate } }),
  };

  if (params.settlementStatus !== 2) {
    where.isSettled = params.settlementStatus;
  }
  if (params.settlementStatus === 0 && !params.fromDate && !params.toDate && !params.invoiceNo) {
    // "Open pledges" means every open pledge, not only the last 100 days.
    delete where.loanDate;
  }
  if (params.customerId) {
    delete where.loanDate;
    where.customerId = BigInt(params.customerId);
  }
  if (params.due && !params.invoiceNo) {
    // Renew-by states cover every open pledge, whatever its loan date.
    const { attentionWheres } = await import('../dashboard/dashboard.service.js');
    delete where.loanDate;
    Object.assign(where, attentionWheres(params.branchId)[params.due]);
  }

  if (params.search || params.fatherHusbandName) {
    where.customer = {
      isDeleted: false,
      // Name or mobile number (counter staff often know only one of them).
      ...(params.search
        ? {
            OR: [
              { name: { contains: params.search, mode: 'insensitive' as const } },
              { mobileNo: { contains: params.search } },
            ],
          }
        : {}),
      ...(params.fatherHusbandName
        ? { fatherHusbandName: { contains: params.fatherHusbandName, mode: 'insensitive' } }
        : {}),
    };
  }

  const listToday = parseDateOnly(todayInIndia());
  const [rows, total] = await Promise.all([
    prisma.loan.findMany({
      where,
      include: {
        customer: {
          select: {
            id: true,
            customerId: true,
            name: true,
            fatherHusbandName: true,
            address1: true,
            mobileNo: true,
          },
        },
        bankDeposits: { where: { isBankSettled: false }, take: 1 },
        items: { select: { subCategory: { select: { nameEn: true } } } },
        partPayments: true,
        auctionNotice: { select: { status: true } },
      },
      orderBy:
        params.due === 'followup'
          ? [{ riskScore: 'desc' }, { loanAmount: 'desc' }]
          : params.due
            ? { renewalDate: 'asc' }
            : { loanDate: 'desc' },
      skip: (params.page - 1) * params.limit,
      take: params.limit,
    }),
    prisma.loan.count({ where }),
  ]);

  return {
    items: rows.map((r) => ({
      id: Number(r.id),
      invoiceNo: Number(r.invoiceNo),
      customer: serializeCustomer(r.customer),
      loanDate: formatDateOnly(r.loanDate),
      renewalDate: formatDateOnly(r.renewalDate),
      loanAmount: dec(r.loanAmount),
      interest: dec(r.interest),
      commodityType: r.commodityTypeId,
      commodityTypeLabel: commodityLabel(r.commodityTypeId),
      netWeightGold: dec(r.netWeightGold),
      netWeightSilver: dec(r.netWeightSilver),
      settlementStatus: r.isSettled,
      settlementStatusLabel: SETTLEMENT_LABELS[r.isSettled] ?? 'unknown',
      defaultStatus: r.defaultStatus,
      bankDepositStatus: r.bankDeposits.length > 0 ? 'open' : null,
      atBank: r.bankDeposits[0]?.bankName ?? null,
      itemsSummary: [...new Set(r.items.map((i) => i.subCategory.nameEn))].join(', '),
      interestDue: r.isSettled === 0 ? interestDueOf(buildLoanInterestCalc(r, listToday)) : 0,
      auctionStatus: r.auctionNotice?.status ?? null,
      ...(r.isSettled === 0 ? serializeRisk(r) : serializeRisk({ riskScore: null, riskLevel: null, riskReasons: null, riskScoredOn: null })),
      permissions: {
        canEdit: r.isSettled === 0 && r.bankDeposits.length === 0,
        canRenew: r.isSettled === 0 && r.bankDeposits.length === 0,
        canClose: r.isSettled === 0 && r.bankDeposits.length === 0,
        canPartialPay: r.isSettled === 0,
        canBankLoan: r.isSettled === 0 && r.bankDeposits.length === 0,
      },
    })),
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.ceil(total / params.limit),
    },
  };
}

export async function getLoanById(id: number, branchId: number) {
  const row = await prisma.loan.findUnique({
    where: { id: BigInt(id) },
    include: {
      customer: {
        include: {
          kycDocuments: { where: { documentType: 'signature' }, orderBy: { uploadedOn: 'desc' }, take: 1 },
        },
      },
      items: {
        include: {
          subCategory: true,
          item: true,
          purity: true,
          inventoryMeta: true,
        },
      },
      partPayments: { orderBy: { payDate: 'asc' } },
      bankDeposits: true,
      topUpDetails: { take: 1, orderBy: { createdAt: 'desc' } },
      branch: true,
    },
  });

  if (!row) throw new AppError(404, 'LOAN_NOT_FOUND', 'Loan not found');
  assertLoanInBranch(row.branchId, branchId);

  const interestCalculation = row.isSettled === 0 ? buildLoanInterestCalc(row) : null;

  const topUp = row.topUpDetails[0];
  const settlementBreakdown =
    row.isSettled !== 0 && topUp
      ? {
          interestAmount: dec(topUp.interestAmt),
          totalMonths: dec(topUp.totMonth),
          totalPayable: dec(topUp.totPayAmt) + dec(topUp.interestDisAmt),
          discount: dec(topUp.interestDisAmt),
          netPayable: dec(topUp.totPayAmt),
          topUpAmount: dec(topUp.topupAmt),
        }
      : null;

  const loanHistory =
    row.isSettled !== 2 && row.oldLoanId.trim()
      ? await buildLoanHistory(row.oldLoanId, branchId)
      : [];

  const organization = await getOrganizationSettings();
  const openBankDeposits = row.bankDeposits.filter((b) => !b.isBankSettled);

  const qrEnabled = await isQrCodesEnabled();
  // Packet code (opaque). Loans labelled before packets keep their old QR text for one release.
  const qrCode = row.qrCode ?? null;
  const packet = await prisma.vaultPacket.findUnique({
    where: { loanId: row.id },
    select: { code: true, status: true, lockerNo: true, sealNo: true },
  });

  return {
    id: Number(row.id),
    invoiceNo: Number(row.invoiceNo),
    loanDate: formatDateOnly(row.loanDate),
    renewalDate: formatDateOnly(row.renewalDate),
    loanCondition: row.loanCondition,
    loanConditionLabel: conditionToCode(row.loanCondition) === 'personal' ? 'Personal' : 'General',
    loanConditionDeadlineMonth: row.loanConditionDeadlineMonth,
    conditionTimeType: row.conditionTimeType,
    loanCustomerType: row.loanCustomerType,
    loanCustomerTypeLabel: customerTypeToCode(row.loanCustomerType) === 'other' ? 'Other shop' : 'General',
    commodityType: row.commodityTypeId,
    commodityTypeLabel: commodityLabel(row.commodityTypeId),
    commodityTypeCode: commodityFromId(row.commodityTypeId),
    loanAmount: dec(row.loanAmount),
    loanAmountWords: row.loanAmountWords,
    interest: dec(row.interest),
    netWeightGold: dec(row.netWeightGold),
    netWeightSilver: dec(row.netWeightSilver),
    deadLineMonth: row.deadLineMonth,
    settlementStatus: row.isSettled,
    settlementStatusLabel: SETTLEMENT_LABELS[row.isSettled] ?? 'unknown',
    isBillSettled: row.isBillSettled,
    settledAmount: dec(row.settledAmount),
    loanSettledDate: row.loanSettledDate ? formatDateOnly(row.loanSettledDate) : null,
    settlementMode: row.settlementMode,
    awaitingRelease: row.awaitingRelease,
    oldLoanId: row.oldLoanId,
    defaultStatus: row.defaultStatus,
    customer: serializeCustomer(row.customer),
    qrCode,
    qrPrintEnabled: qrEnabled,
    packet,
    organization,
    branch: {
      id: row.branch.id,
      code: row.branch.code,
      name: row.branch.name,
      address: row.branch.address,
      landline: row.branch.landline,
      phone: row.branch.phone,
      whatsapp: row.branch.whatsapp,
      // Pawn ticket layout follows the branch state; licence number printed on the ticket
      state: row.branch.state,
      licenceNo: row.branch.licenceNo,
      receiptLanguage: row.branch.receiptLanguage,
    },
    items: await Promise.all(row.items.map(serializeLoanItem)),
    valuation: {
      marketValue: row.marketValue == null ? null : dec(row.marketValue),
      eligibleAmount: row.eligibleAmount == null ? null : dec(row.eligibleAmount),
      ltvPercent: row.ltvPercent == null ? null : dec(row.ltvPercent),
      ltvCapPercent: row.ltvCapPercent == null ? null : dec(row.ltvCapPercent),
      ltvOverride: row.ltvOverride,
      ltvOverrideReason: row.ltvOverrideReason,
    },
    interestTerms: {
      method: row.interestMethod,
      advanceInterestMonths: row.advanceInterestMonths,
      advanceInterestAmount: dec(row.advanceInterestAmount),
      penalRatePerMonth: dec(row.penalRatePerMonth),
      amountPaidOut: dec(row.loanAmount) - dec(row.advanceInterestAmount),
      renewalFee: dec(row.renewalFee),
    },
    risk: row.isSettled === 0 ? serializeRisk(row) : null,
    atBank: row.bankDeposits.find((b) => !b.isBankSettled)?.bankName ?? null,
    // For the pawn ticket: customer photo and signature (short-lived links).
    customerPhotoUrl: row.customer.photoImage ? await getFileUrl(row.customer.photoImage) : null,
    customerSignatureUrl: row.customer.kycDocuments[0] ? await getFileUrl(row.customer.kycDocuments[0].filePath) : null,
    interestCalculation,
    settlementBreakdown,
    loanHistory,
    partPayments: row.partPayments.map((p) => ({
      id: Number(p.id),
      amount: dec(p.amount),
      principalPart: dec(p.principalPart),
      interestPart: dec(p.interestPart),
      payDate: formatDateOnly(p.payDate),
    })),
    bankDeposits: row.bankDeposits.map((b) => ({
      id: Number(b.id),
      bankName: b.bankName,
      depositAmount: dec(b.depositAmount),
      depositDate: b.depositDate ? formatDateOnly(b.depositDate) : null,
      maturityDate: b.maturityDate ? formatDateOnly(b.maturityDate) : null,
      closingDate: b.closingDate ? formatDateOnly(b.closingDate) : null,
      isBankSettled: b.isBankSettled,
    })),
    permissions: {
      canEdit: row.isSettled === 0 && openBankDeposits.length === 0,
      canRenew: row.isSettled === 0 && openBankDeposits.length === 0,
      canClose: row.isSettled === 0 && openBankDeposits.length === 0,
      canPartialPay: row.isSettled === 0,
      canBankLoan: row.isSettled === 0 && openBankDeposits.length === 0,
    },
    createdOn: row.createdOn.toISOString(),
    updatedOn: row.updatedOn.toISOString(),
  };
}

export async function checkInvoice(invoiceNo: number, branchId: number, excludeLoanId?: number) {
  const available = await assertInvoiceAvailable(
    invoiceNo,
    branchId,
    excludeLoanId ? BigInt(excludeLoanId) : undefined
  );
  return {
    invoiceNo,
    available,
    ...(available ? {} : { message: 'Receipt number already exists' }),
  };
}

export async function calculateInterest(
  loanAmount: number,
  commodityType: CommodityCode,
  loanCustomerType: CustomerTypeCode,
  branchId: number
) {
  const result = await getInterestRate(loanAmount, commodityType, loanCustomerType, branchId);
  return {
    loanAmount,
    interestRate: result.interestRate,
    commodityType,
    loanCustomerType,
    slab: result.slab,
  };
}

/** Who is acting; `approved` is set when an approved request is being carried out. */
export type LoanActor = ApprovalCtx;

function actorOf(ctx: LoanActor | number | undefined): { userId: number; ctx: ApprovalCtx | undefined } {
  if (typeof ctx === 'number') return { userId: ctx, ctx: undefined };
  return { userId: ctx?.actor.userId ?? 1, ctx };
}

/** Valuation preview for the loan form (no checks enforced, nothing saved). */
export async function valuateLoan(input: ValuationInput, branchId: number) {
  const date = input.loanDate ?? formatDateOnly(new Date());
  const v = await valueLoan({
    branchId,
    date,
    commodityType: input.commodityType,
    loanAmount: input.loanAmount,
    items: input.items,
  });
  return {
    rateDate: v.rateDate,
    items: v.items,
    totalNetWeight: Math.round(v.items.reduce((s, i) => s + i.netWeight, 0) * 1000) / 1000,
    marketValue: v.marketValue,
    missingPurityIds: v.missingPurityIds,
    ltv: v.ltv && { ...v.ltv, ltvPercent: Number.isFinite(v.ltv.ltvPercent) ? v.ltv.ltvPercent : null },
  };
}

function itemCreateRows(valuation: LoanValuation, items: LoanItemInput[]) {
  return items.map((item, idx) => ({
    itemId: BigInt(item.itemId),
    subCategoryId: item.subCategoryId,
    purityId: valuation.items[idx].purityId,
    noOfItems: item.noOfItems,
    ...itemValuationColumns(valuation.items[idx]),
  }));
}

export async function createLoan(input: CreateLoanInput, branchId: number, actor?: LoanActor | number) {
  const { userId, ctx } = actorOf(actor);
  await assertCustomerExists(input.customerId);

  const available = await assertInvoiceAvailable(input.invoiceNo, branchId);
  if (!available) {
    throw new AppError(409, 'DUPLICATE_INVOICE', 'Receipt number already exists');
  }

  const loanDate = parseDateOnly(input.loanDate);
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  if (loanDate > today) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Loan date cannot be in the future');
  }

  const commodityTypeId = commodityToId(input.commodityType);
  await validateItems(input.items, commodityTypeId);

  // Value the items at the day's rate and apply the LTV cap (server-side, never trusted from the form).
  const valuation = await valueLoan({
    branchId,
    date: input.loanDate,
    commodityType: input.commodityType,
    loanAmount: input.loanAmount,
    items: input.items,
  });
  const override = await enforceLendingRules(valuation, { override: input.ltvOverride });

  const { interestRate, scheme } = await getInterestRate(
    input.loanAmount,
    input.commodityType,
    input.loanCustomerType,
    branchId
  );

  const { renewalDate, deadLineMonth } = computeRenewalDate(
    loanDate,
    input.loanCondition,
    input.loanConditionDeadlineMonth ?? undefined,
    (input.conditionTimeType ?? undefined) as 1 | 2 | 3 | 4 | undefined
  );

  const weights = sumNetWeight(valuation.items, input.commodityType);
  const advanceInterestAmount = advanceInterestFor(input.loanAmount, interestRate, scheme.advanceInterestMonths);
  await requireApproval(loanApprovalChecks(input.loanAmount, input.loanAmount - advanceInterestAmount, override), ctx);

  const loan = await prisma.$transaction(async (tx) => {
    const created = await tx.loan.create({
      data: {
        customerId: BigInt(input.customerId),
        invoiceNo: BigInt(input.invoiceNo),
        loanDate,
        loanCondition: conditionFromCode(input.loanCondition),
        loanConditionDeadlineMonth: input.loanConditionDeadlineMonth ?? 0,
        conditionTimeType: input.conditionTimeType ?? 0,
        loanCustomerType: customerTypeFromCode(input.loanCustomerType),
        commodityTypeId,
        ...weights,
        loanAmount: input.loanAmount,
        loanAmountWords: input.loanAmountWords,
        interest: interestRate,
        interestMethod: scheme.method,
        advanceInterestMonths: scheme.advanceInterestMonths,
        advanceInterestAmount,
        penalRatePerMonth: scheme.penalRatePerMonth,
        ...loanValuationColumns(valuation, override, userId),
        deadLineMonth,
        renewalDate,
        branchId,
        createdBy: BigInt(userId),
        updatedBy: BigInt(userId),
        items: { create: itemCreateRows(valuation, input.items) },
      },
    });
    // The packet label (opaque QR) is made with the loan, in the same transaction.
    await ensurePacket(tx, created.id, userId, input.lockerNo ?? null);
    return created;
  });

  await notifyLoanEvent('loan_created', loan.id);

  return {
    id: Number(loan.id),
    invoiceNo: Number(loan.invoiceNo),
    interest: dec(loan.interest),
    interestMethod: loan.interestMethod,
    advanceInterestAmount: dec(loan.advanceInterestAmount),
    amountPaidOut: round2(dec(loan.loanAmount) - dec(loan.advanceInterestAmount)),
    renewalDate: formatDateOnly(loan.renewalDate),
    netWeightGold: dec(loan.netWeightGold),
    netWeightSilver: dec(loan.netWeightSilver),
    marketValue: loan.marketValue == null ? null : dec(loan.marketValue),
    ltvPercent: loan.ltvPercent == null ? null : dec(loan.ltvPercent),
    ltvOverride: loan.ltvOverride,
    settlementStatus: loan.isSettled,
  };
}

export async function updateLoan(id: number, input: UpdateLoanInput, branchId: number, actor?: LoanActor | number) {
  const { userId, ctx } = actorOf(actor);
  assertPinUnlessApproved(input.securityPin, ctx);

  const existing = await prisma.loan.findUnique({ where: { id: BigInt(id) } });
  if (!existing) throw new AppError(404, 'LOAN_NOT_FOUND', 'Loan not found');
  assertLoanInBranch(existing.branchId, branchId);
  if (existing.isSettled !== 0) {
    throw new AppError(409, 'LOAN_NOT_EDITABLE', 'Only open loans can be edited');
  }

  const available = await assertInvoiceAvailable(input.invoiceNo, branchId, existing.id);
  if (!available) {
    throw new AppError(409, 'DUPLICATE_INVOICE', 'Receipt number already exists');
  }

  const commodityTypeId = commodityToId(input.commodityType);
  await validateItems(input.items, commodityTypeId);

  // Re-value at the rate of the loan date. Loans from before rates existed are not blocked
  // for a missing rate, but an amount above the cap still needs an override.
  const valuation = await valueLoan({
    branchId,
    date: existing.loanDate,
    commodityType: input.commodityType,
    loanAmount: input.loanAmount,
    items: input.items,
  });
  const override =
    valuation.missingPurityIds.length && existing.marketValue == null
      ? { override: false as const, reason: null }
      : await enforceLendingRules(valuation, { override: input.ltvOverride });
  const weights = sumNetWeight(valuation.items, input.commodityType);

  // Changing a loan after its loan date needs approval; so do a larger amount or an override.
  const editedLater = formatDateOnly(existing.loanDate) < formatDateOnly(new Date());
  await requireApproval(
    [
      ...(editedLater ? [{ type: 'loan_edit' as const, reason: `Edit of receipt ${existing.invoiceNo} after its loan date` }] : []),
      ...loanApprovalChecks(input.loanAmount, 0, override).filter(
        (c) => c.type !== 'cash_over_limit' && (c.type !== 'loan_large' || input.loanAmount > dec(existing.loanAmount))
      ),
    ],
    ctx
  );

  const loan = await prisma.$transaction(async (tx) => {
    await tx.loanItem.deleteMany({ where: { loanId: existing.id } });
    return tx.loan.update({
      where: { id: existing.id },
      data: {
        invoiceNo: BigInt(input.invoiceNo),
        loanCondition: conditionFromCode(input.loanCondition),
        loanConditionDeadlineMonth: input.loanConditionDeadlineMonth ?? 0,
        conditionTimeType: input.conditionTimeType ?? 0,
        loanCustomerType: customerTypeFromCode(input.loanCustomerType),
        commodityTypeId,
        ...weights,
        loanAmount: input.loanAmount,
        loanAmountWords: input.loanAmountWords,
        interest: input.interest,
        ...loanValuationColumns(valuation, override, userId),
        advanceInterestAmount: advanceInterestFor(input.loanAmount, input.interest, existing.advanceInterestMonths),
        updatedBy: BigInt(userId),
        items: { create: itemCreateRows(valuation, input.items) },
      },
    });
  });

  await prisma.$transaction((tx) => ensurePacket(tx, loan.id, userId));

  return {
    id: Number(loan.id),
    invoiceNo: Number(loan.invoiceNo),
    loanAmount: dec(loan.loanAmount),
    netWeightGold: dec(loan.netWeightGold),
    netWeightSilver: dec(loan.netWeightSilver),
    updatedOn: loan.updatedOn.toISOString(),
  };
}

export async function deleteLoan(id: number, securityPin: string | undefined, branchId: number, actor?: LoanActor | number) {
  const { ctx } = actorOf(actor);
  assertPinUnlessApproved(securityPin, ctx);

  const existing = await prisma.loan.findUnique({ where: { id: BigInt(id) } });
  if (!existing) throw new AppError(404, 'LOAN_NOT_FOUND', 'Loan not found');
  assertLoanInBranch(existing.branchId, branchId);
  if (existing.isSettled !== 0) {
    throw new AppError(409, 'LOAN_NOT_EDITABLE', 'Only open loans can be voided');
  }
  await requireApproval([{ type: 'loan_delete', reason: `Delete receipt ${existing.invoiceNo}` }], ctx);

  await prisma.$transaction(async (tx) => {
    await tx.loanItem.deleteMany({ where: { loanId: existing.id } });
    await tx.loan.delete({ where: { id: existing.id } });
  });

  return {
    id: Number(existing.id),
    invoiceNo: Number(existing.invoiceNo),
    voidedAt: new Date().toISOString(),
  };
}

/** Photo of a pledged item, taken at the counter before the packet is sealed. */
export async function uploadLoanItemPhoto(
  loanId: number,
  itemId: number,
  branchId: number,
  file: { buffer: Buffer; mimetype: string }
) {
  const item = await prisma.loanItem.findFirst({
    where: { id: BigInt(itemId), loanId: BigInt(loanId) },
    include: { loan: { select: { branchId: true } }, inventoryMeta: true },
  });
  if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Loan item not found');
  assertLoanInBranch(item.loan.branchId, branchId);
  if (!file.mimetype.startsWith('image/')) {
    throw new AppError(422, 'INVALID_FILE_TYPE', 'Item photo must be an image');
  }

  const key = buildLoanItemPhotoKey(loanId, itemId, file.mimetype, requireTenantId());
  await saveFile(file.buffer, file.mimetype, key);
  const old = item.inventoryMeta?.photoUrl;
  await prisma.inventoryMeta.upsert({
    where: { loanItemId: item.id },
    create: { loanItemId: item.id, photoUrl: key },
    update: { photoUrl: key },
  });
  if (old && !/^(https?:)?\//.test(old)) await deleteFile(old).catch(() => {});
  return { itemId, photoUrl: await getFileUrl(key) };
}

/**
 * Open loans whose debt (principal + interest so far) has grown above the shop's at-risk
 * share of today's gold value. Loans without a rate for today are left out.
 */
export async function listAtRiskLoans(branchId: number, today = formatDateOnly(new Date())) {
  const { getRateMap } = await import('../rates/rate.service.js');
  const { getLendingSettings } = await import('../settings/organization.service.js');
  const [rates, settings] = await Promise.all([getRateMap(branchId, today), getLendingSettings()]);
  if (rates.size === 0) return { date: today, rateAvailable: false, threshold: settings.atRiskLtvPercent, items: [] };

  const loans = await prisma.loan.findMany({
    where: { branchId, isSettled: 0 },
    include: {
      customer: { select: { name: true, mobileNo: true } },
      items: { select: { netWeight: true, purityId: true } },
      partPayments: { select: { amount: true, payDate: true } },
    },
  });
  const asOf = parseDateOnly(today);
  const items = [];
  for (const loan of loans) {
    let value = 0;
    let priced = true;
    for (const i of loan.items) {
      const rate = rates.get(i.purityId);
      if (rate == null) {
        priced = false;
        break;
      }
      value += dec(i.netWeight) * rate;
    }
    if (!priced || value <= 0) continue;
    const calc = buildLoanInterestCalc(loan, asOf);
    const owed = calc?.netPayable ?? dec(loan.loanAmount);
    const ltv = round2((owed / value) * 100);
    if (ltv > settings.atRiskLtvPercent) {
      items.push({
        loanId: Number(loan.id),
        invoiceNo: Number(loan.invoiceNo),
        customerName: loan.customer.name,
        mobileNo: loan.customer.mobileNo,
        owed,
        currentValue: round2(value),
        ltvPercent: ltv,
        renewalDate: formatDateOnly(loan.renewalDate),
      });
    }
  }
  items.sort((a, b) => b.ltvPercent - a.ltvPercent);
  return { date: today, rateAvailable: true, threshold: settings.atRiskLtvPercent, items };
}

export async function exportLoansXlsx(params: Omit<Parameters<typeof listLoans>[0], 'page' | 'limit'>) {
  const ExcelJS = (await import('exceljs')).default;
  const { items } = await listLoans({ ...params, page: 1, limit: 5000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Pledges');
  ws.columns = [
    { header: 'Receipt', key: 'invoiceNo', width: 10 },
    { header: 'Date', key: 'loanDate', width: 12 },
    { header: 'Customer', key: 'customer', width: 26 },
    { header: 'Mobile', key: 'mobile', width: 14 },
    { header: 'Items', key: 'items', width: 24 },
    { header: 'Gold (g)', key: 'gold', width: 10 },
    { header: 'Silver (g)', key: 'silver', width: 10 },
    { header: 'Loan (₹)', key: 'loan', width: 12 },
    { header: 'Interest due (₹)', key: 'interestDue', width: 14 },
    { header: 'Renew by', key: 'renewalDate', width: 12 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'At bank', key: 'atBank', width: 16 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const l of items) {
    ws.addRow({
      invoiceNo: l.invoiceNo,
      loanDate: l.loanDate,
      customer: l.customer.name,
      mobile: (l.customer as { mobileNo?: string }).mobileNo ?? '',
      items: l.itemsSummary,
      gold: l.netWeightGold,
      silver: l.netWeightSilver,
      loan: l.loanAmount,
      interestDue: l.interestDue,
      renewalDate: l.renewalDate,
      status: l.settlementStatusLabel,
      atBank: l.atBank ?? '',
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
