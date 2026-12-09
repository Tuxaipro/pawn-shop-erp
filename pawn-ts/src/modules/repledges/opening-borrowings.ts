import { openingBorrowingAmount, openingBorrowingLines } from '../../lib/gl-accounts.js';
import { postAppJournal } from '../../lib/gl-posting.js';
import { dec } from '../../lib/loan-helper.js';
import { prisma } from '../../lib/prisma.js';

/*
 * Bank re-pledges made before re-pledges were posted to the GL have no receipt entry, so their
 * first principal repayment (Dr 2200) would drive Bank borrowings negative. This brings each
 * still-open one into the books once: Dr 3900 Opening balance adjustment / Cr 2200, dated the
 * pledge date. Not Dr 1010: that money reached the bank long ago and must not inflate today's
 * bank balance. Run per shop from runDataMigrations; a re-pledge that already has a receipt or
 * an opening entry is skipped, so running it again posts nothing.
 */

export const OPENING_BORROWING_REF = 'bank_borrowing_opening';
const RECEIPT_REFS = ['bank_borrowing', OPENING_BORROWING_REF];

async function hasReceipt(branchId: number, refId: string) {
  const n = await prisma.journalEntry.count({
    where: { branchId, referenceType: { in: RECEIPT_REFS }, referenceId: refId },
  });
  return n > 0;
}

/** Posts the missing opening entries for the current shop. Returns how many were posted. */
export async function postOpeningBorrowings() {
  let posted = 0;

  const batches = await prisma.bankPledgeBatch.findMany({ where: { status: 'open' } });
  for (const b of batches) {
    const refId = `batch-${b.id}`;
    if (await hasReceipt(b.branchId, refId)) continue;
    const repaid = await prisma.bankLoanRepayment.aggregate({ where: { batchId: b.id }, _sum: { principal: true } });
    const amount = openingBorrowingAmount(dec(b.balance), dec(repaid._sum.principal ?? 0));
    if (amount <= 0) continue;
    await postAppJournal(prisma, {
      branchId: b.branchId,
      date: b.pledgeDate,
      description: `Opening balance: bank loan ${b.bankName}${b.bankLoanNo ? ` ${b.bankLoanNo}` : ''} batch #${b.id} (taken before GL postings)`,
      lines: openingBorrowingLines(amount),
      ref: { type: OPENING_BORROWING_REF, id: refId },
    });
    posted++;
  }

  // Single pledges (not in a batch) are repaid in full at release, so the deposit is what is owed.
  const deposits = await prisma.bankDeposit.findMany({
    where: { isBankSettled: false, batchId: null },
    include: { loan: { select: { branchId: true, invoiceNo: true } } },
  });
  for (const d of deposits) {
    const refId = `deposit-${d.id}`;
    const branchId = d.loan.branchId;
    if (await hasReceipt(branchId, refId)) continue;
    const amount = openingBorrowingAmount(dec(d.depositAmount), 0);
    if (amount <= 0) continue;
    await postAppJournal(prisma, {
      branchId,
      date: d.depositDate ?? d.createdOn,
      description: `Opening balance: bank loan ${d.bankName}${d.receiptNo ? ` ${d.receiptNo}` : ''}, loan #${d.loan.invoiceNo} (taken before GL postings)`,
      lines: openingBorrowingLines(amount),
      ref: { type: OPENING_BORROWING_REF, id: refId },
    });
    posted++;
  }
  return posted;
}
