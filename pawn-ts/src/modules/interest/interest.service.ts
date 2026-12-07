import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { buildLoanInterestCalc, dec, getOpenLoanOrThrow } from '../../lib/loan-helper.js';
import { notifyLoanEvent } from '../notifications/notification-events.js';
import { parseDateOnly } from '../../lib/loan-dates.js';
import { AppError } from '../../shared/errors.js';

export async function getLoanInterest(loanId: number, branchId: number, asOf?: string) {
  const loan = await getOpenLoanOrThrow(loanId, branchId);
  if (loan.isSettled !== 0) {
    throw new AppError(409, 'LOAN_CLOSED', 'Interest is only calculated for open loans');
  }

  const asOfDate = asOf ? parseDateOnly(asOf) : new Date();
  const calc = buildLoanInterestCalc(loan, asOfDate);

  return {
    loanId,
    invoiceNo: Number(loan.invoiceNo),
    loanAmount: dec(loan.loanAmount),
    interestRate: dec(loan.interest),
    interestMethod: loan.interestMethod,
    loanDate: loan.loanDate.toISOString().slice(0, 10),
    partPayments: loan.partPayments.map((p) => ({
      id: Number(p.id),
      amount: dec(p.amount),
      principalPart: dec(p.principalPart),
      interestPart: dec(p.interestPart),
      payDate: p.payDate.toISOString().slice(0, 10),
    })),
    calculation: calc,
  };
}

export async function listPartPayments(loanId: number, branchId: number) {
  await getOpenLoanOrThrow(loanId, branchId);
  const rows = await prisma.loanPartPayment.findMany({
    where: { loanId: BigInt(loanId) },
    orderBy: { payDate: 'desc' },
  });
  return rows.map((r) => ({
    id: Number(r.id),
    loanId,
    amount: dec(r.amount),
    principalPart: dec(r.principalPart),
    interestPart: dec(r.interestPart),
    payDate: r.payDate.toISOString().slice(0, 10),
  }));
}

type LoanForInterest = Omit<Parameters<typeof buildLoanInterestCalc>[0], 'partPayments'> & {
  partPayments: { id: bigint; amount: Prisma.Decimal; payDate: Date; interestPart: Prisma.Decimal }[];
};

/**
 * How a new payment of `amount` on `payDate` splits.
 * - reducing balance: it all reduces the principal (interest is settled at closing);
 * - flat: it first pays interest accrued so far, the rest reduces the principal.
 * Also checks it does not exceed what is owed on that date.
 */
function splitPayment(loan: LoanForInterest, others: LoanForInterest['partPayments'], amount: number, payDate: Date) {
  const calc = buildLoanInterestCalc({ ...loan, partPayments: others }, payDate);
  if (calc && amount > calc.netPayable) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Partial payment exceeds the amount payable', {
      payable: calc.netPayable,
    });
  }
  if (!calc) return { principalPart: amount, interestPart: 0 };
  if (calc.method === 'reducing') {
    const principalPart = Math.min(amount, calc.principalOutstanding);
    return { principalPart, interestPart: amount - principalPart };
  }
  const interestPaid = others.reduce((s, p) => s + dec(p.interestPart), 0);
  const interestDue = Math.max(0, calc.interestAmount + calc.penalInterest - interestPaid);
  const interestPart = Math.min(amount, interestDue);
  return { principalPart: amount - interestPart, interestPart };
}

async function getPartPaymentForBranch(id: number, branchId: number) {
  const row = await prisma.loanPartPayment.findFirst({
    where: { id: BigInt(id), loan: { branchId } },
    include: {
      loan: { include: { partPayments: { orderBy: { payDate: 'asc' } } } },
    },
  });
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Part payment not found');
  }
  return row;
}

export async function listBranchPartPayments(
  branchId: number,
  options: {
    page?: number;
    limit?: number;
    fromDate?: string;
    toDate?: string;
    search?: string;
  } = {}
) {
  const page = options.page ?? 1;
  const limit = options.limit ?? 20;

  const loanWhere: Prisma.LoanWhereInput = { branchId };

  if (options.search?.trim()) {
    const q = options.search.trim();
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

  const where: Prisma.LoanPartPaymentWhereInput = { loan: loanWhere };

  if (options.fromDate || options.toDate) {
    where.payDate = {
      ...(options.fromDate ? { gte: parseDateOnly(options.fromDate) } : {}),
      ...(options.toDate ? { lte: parseDateOnly(options.toDate) } : {}),
    };
  }

  const [rows, total] = await Promise.all([
    prisma.loanPartPayment.findMany({
      where,
      include: {
        loan: {
          include: {
            customer: {
              select: { name: true, customerId: true, mobileNo: true },
            },
          },
        },
      },
      orderBy: [{ payDate: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.loanPartPayment.count({ where }),
  ]);

  return {
    items: rows.map((r) => ({
      id: Number(r.id),
      loanId: Number(r.loanId),
      invoiceNo: Number(r.loan.invoiceNo),
      customerName: r.loan.customer.name,
      customerId: Number(r.loan.customer.customerId),
      mobileNo: r.loan.customer.mobileNo,
      amount: dec(r.amount),
      payDate: r.payDate.toISOString().slice(0, 10),
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function updatePartPayment(
  id: number,
  branchId: number,
  amount: number,
  payDate: string
) {
  const existing = await getPartPaymentForBranch(id, branchId);
  const loan = existing.loan;

  if (loan.isSettled !== 0) {
    throw new AppError(409, 'LOAN_CLOSED', 'Cannot update partial payment on a closed loan');
  }

  const payDateParsed = parseDateOnly(payDate);
  const otherPayments = loan.partPayments.filter((p) => p.id !== existing.id);
  const split = splitPayment(loan, otherPayments, amount, payDateParsed);

  const row = await prisma.loanPartPayment.update({
    where: { id: BigInt(id) },
    data: { amount, payDate: payDateParsed, ...split },
  });

  return {
    id: Number(row.id),
    loanId: Number(row.loanId),
    amount: dec(row.amount),
    payDate: row.payDate.toISOString().slice(0, 10),
  };
}

export async function deletePartPayment(id: number, branchId: number) {
  const existing = await getPartPaymentForBranch(id, branchId);
  if (existing.loan.isSettled !== 0) {
    throw new AppError(409, 'LOAN_CLOSED', 'Cannot delete partial payment on a closed loan');
  }

  await prisma.loanPartPayment.delete({ where: { id: BigInt(id) } });
  return { id };
}

export async function createPartPayment(
  loanId: number,
  branchId: number,
  amount: number,
  payDate: string,
  userId = 1,
  opts: { paymentMode?: 'cash' | 'upi' } = {}
) {
  const loan = await getOpenLoanOrThrow(loanId, branchId);
  if (loan.isSettled !== 0) {
    throw new AppError(409, 'LOAN_CLOSED', 'Cannot add partial payment to a closed loan');
  }

  const payDateParsed = parseDateOnly(payDate);
  const split = splitPayment(loan, loan.partPayments, amount, payDateParsed);

  const row = await prisma.loanPartPayment.create({
    data: {
      loanId: BigInt(loanId),
      amount,
      payDate: payDateParsed,
      ...split,
      paymentMode: opts.paymentMode ?? 'cash',
      createdBy: BigInt(userId),
    },
  });

  const updatedCalc = buildLoanInterestCalc({ ...loan, partPayments: [...loan.partPayments, row] });
  await notifyLoanEvent('payment_received', loan.id, {
    amount: dec(row.amount),
    balance: updatedCalc?.netPayable ?? 0,
  });

  return {
    id: Number(row.id),
    loanId,
    amount: dec(row.amount),
    principalPart: dec(row.principalPart),
    interestPart: dec(row.interestPart),
    payDate: row.payDate.toISOString().slice(0, 10),
    calculation: updatedCalc,
  };
}
