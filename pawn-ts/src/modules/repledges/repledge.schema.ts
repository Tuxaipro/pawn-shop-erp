import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** The bank's due date must not be before the day the gold went to the bank. */
const maturityAfterDeposit = (v: { depositDate: string; maturityDate?: string }) => !v.maturityDate || v.maturityDate >= v.depositDate;
const maturityError = { message: 'Maturity date is before the deposit date', path: ['maturityDate'] };

export const createBankDepositSchema = z
  .object({
    loanId: z.number().int().positive(),
    customerId: z.number().int().positive().optional(),
    bankName: z.string().min(1).max(200),
    receiptNo: z.string().max(200).optional(),
    depositAmount: z.number().positive(),
    depositDate: isoDate,
    /** When the bank loan falls due; defaults to 12 months after the deposit date */
    maturityDate: isoDate.optional(),
  })
  .refine(maturityAfterDeposit, maturityError);

export const updateMaturitySchema = z.object({ maturityDate: isoDate });

/** cash: paid from the drawer (goes in the cash book); bank: paid from the shop's bank account */
const paymentMode = z.enum(['cash', 'bank']).default('cash');

export const settleBankDepositSchema = z.object({
  closingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  securityPin: z.string().min(1),
  /** Total paid to the bank; defaults to principal + interest to date */
  amountRepaid: z.number().nonnegative().optional(),
  /** Part of the repayment that is interest; defaults to the interest due */
  interestPaid: z.number().nonnegative().optional(),
  /** Bank's yearly rate for a pledge outside a batch (batches keep their own rate) */
  ratePercent: z.number().min(0).max(100).optional(),
  paymentMode,
});

export const depositQuoteQuerySchema = z.object({
  closingDate: isoDate,
  ratePercent: z.coerce.number().min(0).max(100).optional(),
});

export const batchQuoteQuerySchema = z.object({
  releaseDate: isoDate,
  /** Comma-separated pledge ids */
  depositIds: z
    .string()
    .default('')
    .transform((v) => v.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0)),
});

export const batchBankDepositSchema = z
  .object({
    bankName: z.string().min(1).max(200),
    receiptNo: z.string().max(200).optional(),
    depositDate: isoDate,
    maturityDate: isoDate.optional(),
    ratePercent: z.number().min(0).max(100).optional(),
    items: z
      .array(
        z.object({
          loanId: z.number().int().positive(),
          depositAmount: z.number().positive(),
        })
      )
      .min(1)
      .max(50),
  })
  .refine(maturityAfterDeposit, maturityError);

export const listBankDepositsQuerySchema = z.object({
  loanId: z.coerce.number().int().positive().optional(),
  isSettled: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export const releaseFromBatchSchema = z.object({
  depositIds: z.array(z.number().int().positive()).min(1).max(200),
  amountRepaid: z.number().nonnegative(),
  interestPaid: z.number().nonnegative().optional(),
  paymentMode,
  releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  securityPin: z.string().min(1),
});
