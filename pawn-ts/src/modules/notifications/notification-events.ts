import { formatDateOnly } from '../../lib/loan-dates.js';
import { dec } from '../../lib/loan-helper.js';
import { prisma } from '../../lib/prisma.js';
import { queueMessage, type TemplateVars } from './notification.service.js';

export type LoanEvent =
  | 'loan_created'
  | 'interest_due'
  | 'interest_due_link'
  | 'payment_received'
  | 'loan_closed'
  | 'margin_alert'
  | 'auction_notice'
  | 'auction_refund';

/**
 * Queue the WhatsApp message for a loan event. Never throws: a messaging problem must not
 * undo or block the loan operation that triggered it.
 */
export async function notifyLoanEvent(
  event: LoanEvent,
  loanId: bigint,
  extra: TemplateVars = {},
  opts: { emailTemplateKey?: string } = {}
) {
  try {
    const loan = await prisma.loan.findUnique({
      where: { id: loanId },
      include: { customer: true },
    });
    if (!loan) return null;
    const weight = dec(loan.netWeightGold) + dec(loan.netWeightSilver);
    return await queueMessage({
      templateKey: event,
      customer: loan.customer,
      branchId: loan.branchId,
      loanId: loan.id,
      emailTemplateKey: opts.emailTemplateKey,
      // The new-loan email carries a PDF copy of the pawn ticket.
      attachTicket: event === 'loan_created',
      vars: {
        customer_name: loan.customer.name,
        receipt_no: String(loan.invoiceNo),
        amount: dec(loan.loanAmount),
        weight: weight.toFixed(3),
        due_date: formatDateOnly(loan.renewalDate),
        date: formatDateOnly(new Date()),
        ...extra,
      },
    });
  } catch (e) {
    console.error(`[notifications] could not queue ${event} for loan ${loanId}:`, e);
    return null;
  }
}
