import { prisma } from '../../lib/prisma.js';
import { dec } from '../../lib/loan-helper.js';
import { AppError } from '../../shared/errors.js';
import { settingsRow } from '../settings/organization.service.js';
import { buildCustomerStatement } from './customer.statement.js';

/** Statement of account for one customer's loans in one branch. */
export async function getCustomerStatement(customerId: number, branchId: number, range: { from?: string; to?: string }) {
  const customer = await prisma.customer.findFirst({
    where: { id: BigInt(customerId), isDeleted: false },
    select: { id: true, customerId: true, name: true, fatherHusbandName: true, mobileNo: true, address1: true, address2: true, city: true, pinCode: true },
  });
  if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
  if (range.from && range.to && range.from > range.to) {
    throw new AppError(422, 'VALIDATION_ERROR', 'From date is after the to date');
  }

  const [rows, branch, org] = await Promise.all([
    prisma.loan.findMany({
      where: { customerId: customer.id, branchId },
      include: {
        partPayments: { orderBy: { payDate: 'asc' } },
        topUpDetails: true,
        auctionNotice: true,
      },
      orderBy: { loanDate: 'asc' },
    }),
    prisma.branch.findUnique({ where: { id: branchId }, select: { name: true, address: true, licenceNo: true } }),
    settingsRow(),
  ]);

  const statement = buildCustomerStatement(
    rows.map((l) => ({
      id: Number(l.id),
      invoiceNo: Number(l.invoiceNo),
      loanDate: l.loanDate,
      renewalDate: l.renewalDate,
      loanAmount: dec(l.loanAmount),
      interestRate: dec(l.interest),
      interestMethod: l.interestMethod,
      penalRatePerMonth: dec(l.penalRatePerMonth),
      advanceInterestAmount: dec(l.advanceInterestAmount),
      renewalFee: dec(l.renewalFee),
      isSettled: l.isSettled,
      settledAmount: dec(l.settledAmount),
      loanSettledDate: l.loanSettledDate,
      settlementMode: l.settlementMode,
      oldLoanId: l.oldLoanId,
      partPayments: l.partPayments.map((p) => ({
        id: Number(p.id),
        payDate: p.payDate,
        amount: dec(p.amount),
        principalPart: dec(p.principalPart),
        interestPart: dec(p.interestPart),
        paymentMode: p.paymentMode,
      })),
      topUps: l.topUpDetails.map((t) => ({
        topupAmt: dec(t.topupAmt),
        closeAmt: dec(t.closeAmt),
        interestDisAmt: dec(t.interestDisAmt),
        totPayAmt: dec(t.totPayAmt),
        createdAt: t.createdAt,
      })),
      auction: l.auctionNotice
        ? {
            status: l.auctionNotice.status,
            saleAmount: l.auctionNotice.saleAmount != null ? dec(l.auctionNotice.saleAmount) : null,
            interestOwed: l.auctionNotice.interestOwed != null ? dec(l.auctionNotice.interestOwed) : null,
            surplusRefund: l.auctionNotice.surplusRefund != null ? dec(l.auctionNotice.surplusRefund) : null,
            deficitAmount: l.auctionNotice.deficitAmount != null ? dec(l.auctionNotice.deficitAmount) : null,
            refundStatus: l.auctionNotice.refundStatus,
            refundPaidOn: l.auctionNotice.refundPaidOn,
            completedOn: l.auctionNotice.completedOn,
          }
        : null,
    })),
    range
  );

  return {
    shop: {
      name: org.companyName || branch?.name || '',
      branch: branch?.name ?? '',
      address: branch?.address ?? '',
      licenceNo: branch?.licenceNo ?? '',
    },
    customer: {
      id: Number(customer.id),
      customerId: Number(customer.customerId),
      name: customer.name,
      fatherHusbandName: customer.fatherHusbandName,
      mobileNo: customer.mobileNo,
      address: [customer.address1, customer.address2, customer.city, customer.pinCode].filter(Boolean).join(', '),
    },
    ...statement,
  };
}
