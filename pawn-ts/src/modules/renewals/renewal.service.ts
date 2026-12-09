import { ensurePacket, onLoanEvent as onVaultLoanEvent } from '../vault/vault.service.js';
import { prisma } from '../../lib/prisma.js';
import { renewalFeeLines } from '../../lib/gl-accounts.js';
import { postAppJournal } from '../../lib/gl-posting.js';
import {
  assertNoOpenBankDeposit,
  buildLoanInterestCalc,
  dec,
  getOpenLoanOrThrow,
  sumPartPayments,
} from '../../lib/loan-helper.js';
import { advanceInterestFor } from '../../lib/interest-engine.js';
import { commodityFromId } from '../../lib/interest.js';
import { notifyLoanEvent } from '../notifications/notification-events.js';
import {
  enforceLendingRules,
  itemValuationColumns,
  loanApprovalChecks,
  loanValuationColumns,
  valueLoan,
} from '../loans/loan-valuation.js';
import { assertPinUnlessApproved, requireApproval } from '../approvals/approval.service.js';
import type { ApprovalCheck, ApprovalCtx } from '../approvals/approval-rules.js';

function waiverChecks(amount: number, invoiceNo: number): ApprovalCheck[] {
  return amount > 0
    ? [{ type: 'interest_waiver', amount, reason: `Interest discount ₹${amount.toLocaleString('en-IN')} on receipt ${invoiceNo}` }]
    : [];
}
import { computeRenewalDate, formatDateOnly, parseDateOnly } from '../../lib/loan-dates.js';
import { assertSecurityPin } from '../../lib/security.js';
import { AppError } from '../../shared/errors.js';
import { conditionToCode } from '../loans/loan.constants.js';
import { renewalSettlement } from './renewal-summary.js';

export async function getSettlementPreview(loanId: number, branchId: number, asOf?: string) {
  const loan = await getOpenLoanOrThrow(loanId, branchId);
  if (loan.isSettled !== 0) {
    throw new AppError(409, 'LOAN_CLOSED', 'Loan is already settled');
  }

  const partTotal = sumPartPayments(loan.partPayments);
  const asOfDate = asOf ? parseDateOnly(asOf) : new Date();
  const calc = buildLoanInterestCalc(loan, asOfDate);

  const openBank = loan.bankDeposits.length > 0;

  return {
    loanId,
    invoiceNo: Number(loan.invoiceNo),
    customerName: loan.customer.name,
    loanAmount: dec(loan.loanAmount),
    interestRate: dec(loan.interest),
    partPaymentTotal: partTotal,
    calculation: calc,
    canClose: !openBank,
    canRenew: !openBank,
    openBankDeposit: openBank,
  };
}

export async function closeLoan(
  loanId: number,
  branchId: number,
  settledAmount: number,
  loanSettledDate: string,
  securityPin: string | undefined,
  interestDisAmt = 0,
  userId = 1,
  ctx?: ApprovalCtx,
  opts: { settlementMode?: 'cash' | 'upi'; awaitingRelease?: boolean } = {}
) {
  assertPinUnlessApproved(securityPin, ctx);
  const loan = await getOpenLoanOrThrow(loanId, branchId);
  if (loan.isSettled !== 0) {
    throw new AppError(409, 'LOAN_CLOSED', 'Loan is already settled');
  }
  await assertNoOpenBankDeposit(loan.id);
  await requireApproval(waiverChecks(interestDisAmt, Number(loan.invoiceNo)), ctx);

  const settledDate = parseDateOnly(loanSettledDate);
  const calc = buildLoanInterestCalc(loan, settledDate);
  const expectedNet = calc ? calc.netPayable - interestDisAmt : settledAmount;

  await prisma.$transaction(async (tx) => {
    await tx.loanTopUp.create({
      data: {
        loanId: loan.id,
        closeAmt: settledAmount,
        interestAmt: calc?.interestAmount ?? 0,
        interestDisAmt,
        totMonth: calc?.totalMonths ?? 0,
        totPayAmt: expectedNet,
      },
    });
    await tx.loan.update({
      where: { id: loan.id },
      data: {
        isSettled: 1,
        isBillSettled: 1,
        settledAmount,
        loanSettledDate: settledDate,
        settlementMode: opts.settlementMode ?? 'cash',
        awaitingRelease: opts.awaitingRelease ?? false,
        updatedBy: BigInt(userId),
      },
    });
  });

  await onVaultLoanEvent(loan.id, 'closed', userId);
  await notifyLoanEvent('loan_closed', loan.id, { date: formatDateOnly(settledDate) });

  return {
    loanId,
    invoiceNo: Number(loan.invoiceNo),
    settlementStatus: 1,
    settledAmount,
    loanSettledDate: formatDateOnly(settledDate),
  };
}

export async function renewLoan(
  loanId: number,
  branchId: number,
  input: {
    newInvoiceNo: number;
    newLoanAmount: number;
    loanAmountWords: string;
    loanDate: string;
    interestDisAmt?: number;
    renewalFee?: number;
    ltvOverride?: { reason: string };
  },
  securityPin: string | undefined,
  userId = 1,
  ctx?: ApprovalCtx
) {
  assertPinUnlessApproved(securityPin, ctx);
  const loan = await getOpenLoanOrThrow(loanId, branchId);
  if (loan.isSettled !== 0) {
    throw new AppError(409, 'LOAN_CLOSED', 'Loan is already settled');
  }
  await assertNoOpenBankDeposit(loan.id);

  const existingInvoice = await prisma.loan.findFirst({
    where: { branchId: loan.branchId, invoiceNo: BigInt(input.newInvoiceNo) },
  });
  if (existingInvoice) {
    throw new AppError(409, 'DUPLICATE_INVOICE', 'New receipt number already exists');
  }

  const loanDate = parseDateOnly(input.loanDate);
  const calc = buildLoanInterestCalc(loan, loanDate);

  // The renewed loan is a new loan on the same gold: value it at the renewal date's rate.
  const commodityType = commodityFromId(loan.commodityTypeId);
  const valuation = await valueLoan({
    branchId: loan.branchId,
    date: input.loanDate,
    commodityType,
    loanAmount: input.newLoanAmount,
    items: loan.items.map((i) => ({
      purityId: i.purityId,
      grossWeight: dec(i.grossWeight) || dec(i.netWeight),
      stoneWeight: dec(i.stoneWeight),
      wastageWeight: dec(i.wastageWeight),
    })),
  });
  const override = await enforceLendingRules(valuation, { override: input.ltvOverride });
  await requireApproval(
    [
      ...waiverChecks(input.interestDisAmt ?? 0, Number(loan.invoiceNo)),
      ...loanApprovalChecks(input.newLoanAmount, 0, override).filter(
        (c) => c.type !== 'cash_over_limit' && (c.type !== 'loan_large' || input.newLoanAmount > dec(loan.loanAmount))
      ),
    ],
    ctx
  );
  const interestDisAmt = input.interestDisAmt ?? 0;
  const renewalFee = Math.round(Math.max(0, input.renewalFee ?? 0) * 100) / 100;
  const settlement = renewalSettlement({
    netPayable: calc?.netPayable ?? 0,
    discount: interestDisAmt,
    renewalFee,
    newLoanAmount: input.newLoanAmount,
  });

  const conditionCode = conditionToCode(loan.loanCondition);
  const { renewalDate, deadLineMonth } = computeRenewalDate(
    loanDate,
    conditionCode,
    loan.loanConditionDeadlineMonth || undefined,
    (loan.conditionTimeType || undefined) as 1 | 2 | 3 | 4 | undefined
  );

  const result = await prisma.$transaction(async (tx) => {
    const priorChain = loan.oldLoanId.trim();
    const newOldLoanId = priorChain ? `${priorChain},${loan.id}` : String(loan.id);

    await tx.loanTopUp.create({
      data: {
        loanId: loan.id,
        topupAmt: input.newLoanAmount,
        interestAmt: calc?.interestAmount ?? 0,
        interestDisAmt,
        totMonth: calc?.totalMonths ?? 0,
        totPayAmt: calc ? calc.netPayable - interestDisAmt : 0,
      },
    });

    await tx.loan.update({
      where: { id: loan.id },
      data: {
        isSettled: 2,
        isBillSettled: 1,
        settledAmount: calc?.netPayable ?? 0,
        loanSettledDate: loanDate,
        updatedBy: BigInt(userId),
      },
    });

    const newLoan = await tx.loan.create({
      data: {
        customerId: loan.customerId,
        invoiceNo: BigInt(input.newInvoiceNo),
        loanDate,
        loanCondition: loan.loanCondition,
        loanConditionDeadlineMonth: loan.loanConditionDeadlineMonth,
        conditionTimeType: loan.conditionTimeType,
        loanCustomerType: loan.loanCustomerType,
        commodityTypeId: loan.commodityTypeId,
        netWeightGold: loan.netWeightGold,
        netWeightSilver: loan.netWeightSilver,
        loanAmount: input.newLoanAmount,
        loanAmountWords: input.loanAmountWords,
        interest: loan.interest,
        interestMethod: loan.interestMethod,
        advanceInterestMonths: loan.advanceInterestMonths,
        advanceInterestAmount: advanceInterestFor(
          input.newLoanAmount,
          dec(loan.interest),
          loan.advanceInterestMonths
        ),
        penalRatePerMonth: loan.penalRatePerMonth,
        renewalFee,
        ...loanValuationColumns(valuation, override, userId),
        deadLineMonth,
        renewalDate,
        oldLoanId: newOldLoanId,
        branchId: loan.branchId,
        createdBy: BigInt(userId),
        updatedBy: BigInt(userId),
        items: {
          create: loan.items.map((item, idx) => ({
            itemId: item.itemId,
            subCategoryId: item.subCategoryId,
            purityId: item.purityId,
            noOfItems: item.noOfItems,
            ...itemValuationColumns(valuation.items[idx]),
          })),
        },
      },
    });

    // Same gold, new receipt: the packet (and its printed label) moves to the new loan.
    const packet = await tx.vaultPacket.findUnique({ where: { loanId: loan.id } });
    if (packet) {
      await tx.vaultPacket.update({
        where: { id: packet.id },
        data: { loanId: newLoan.id, movements: { create: { action: 'renewed', userId, note: `Receipt ${loan.invoiceNo} → ${newLoan.invoiceNo}` } } },
      });
      await tx.loan.update({ where: { id: newLoan.id }, data: { qrCode: packet.code } });
    } else {
      await ensurePacket(tx, newLoan.id, userId);
    }

    // The renewal fee is shop income taken in cash (it is counted in the day book collections).
    if (renewalFee > 0) {
      await postAppJournal(tx, {
        branchId: loan.branchId,
        date: loanDate,
        description: `Renewal fee, receipt ${loan.invoiceNo} → ${newLoan.invoiceNo}`,
        lines: renewalFeeLines(renewalFee),
        ref: { type: 'renewal_fee', id: String(newLoan.id) },
        userId,
      });
    }

    return newLoan;
  });

  await notifyLoanEvent('loan_created', result.id);

  return {
    oldLoanId: loanId,
    oldInvoiceNo: Number(loan.invoiceNo),
    newLoan: {
      id: Number(result.id),
      invoiceNo: Number(result.invoiceNo),
      loanAmount: dec(result.loanAmount),
      renewalDate: formatDateOnly(result.renewalDate),
      settlementStatus: 0,
      renewalFee,
    },
    settlement: {
      ...settlement,
      interestAmount: calc?.interestAmount ?? 0,
      penalInterest: calc?.penalInterest ?? 0,
      penalMonths: calc?.penalMonths ?? 0,
      discount: interestDisAmt,
    },
  };
}

export async function listDefaultLoans(branchId: number, page = 1, limit = 20) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const where = {
    branchId,
    isSettled: 0,
    OR: [{ defaultStatus: true }, { renewalDate: { lt: today } }],
  };

  const [rows, total] = await Promise.all([
    prisma.loan.findMany({
      where,
      include: {
        customer: {
          select: { name: true, mobileNo: true, address1: true },
        },
      },
      orderBy: { renewalDate: 'asc' },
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
      mobileNo: r.customer.mobileNo,
      renewalDate: formatDateOnly(r.renewalDate),
      loanAmount: dec(r.loanAmount),
      defaultStatus: r.defaultStatus,
      isOverdue: r.renewalDate < today,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function setDefaultStatus(loanId: number, branchId: number, defaultStatus: boolean) {
  const loan = await prisma.loan.findUnique({ where: { id: BigInt(loanId) } });
  if (!loan) throw new AppError(404, 'LOAN_NOT_FOUND', 'Loan not found');
  if (loan.branchId !== branchId) {
    throw new AppError(403, 'BRANCH_FORBIDDEN', 'Loan does not belong to the selected branch');
  }

  await prisma.loan.update({
    where: { id: loan.id },
    data: { defaultStatus },
  });

  return { loanId, defaultStatus };
}
