import { z } from 'zod';

export const closeLoanSchema = z.object({
  settledAmount: z.number().nonnegative(),
  loanSettledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  interestDisAmt: z.number().nonnegative().optional(),
  securityPin: z.string().min(1),
});

export const renewLoanSchema = z.object({
  newInvoiceNo: z.number().int().positive(),
  newLoanAmount: z.number().positive(),
  loanAmountWords: z.string().min(1),
  loanDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  interestDisAmt: z.number().nonnegative().optional(),
  /** Renewal fee (service charge) in INR; shop income. */
  renewalFee: z.number().nonnegative().max(10_000_000).optional(),
  securityPin: z.string().min(1),
  ltvOverride: z.object({ reason: z.string().trim().min(5).max(500) }).optional(),
});

export const markDefaultSchema = z.object({
  defaultStatus: z.boolean(),
});
