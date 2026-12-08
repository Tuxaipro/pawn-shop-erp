import { z } from 'zod';

const commodityType = z.enum(['gold', 'silver']);
const loanCondition = z.enum(['general', 'personal']);
const loanCustomerType = z.enum(['general', 'other']);

export const GOLD_PURITY_IDS = [1, 2, 3] as const;
export const SILVER_PURITY_ID = 4;

const grams = z.coerce.number().min(0).max(100000);

/**
 * Weights in grams (3 decimals). The server computes Net = Gross - Stone - Wastage;
 * a netWeight sent alone (older screens) is treated as the gross weight with no stone/wastage.
 */
export const loanItemSchema = z
  .object({
    subCategoryId: z.coerce.number().int().positive(),
    itemId: z.coerce.number().int().positive(),
    purityId: z.coerce.number().int().min(0).max(4),
    noOfItems: z.coerce.number().int().positive(),
    grossWeight: grams.optional(),
    stoneWeight: grams.optional(),
    wastageWeight: grams.optional(),
    netWeight: grams.optional(),
  })
  .refine((i) => (i.grossWeight ?? i.netWeight ?? 0) > 0, {
    message: 'Gross weight is required',
    path: ['grossWeight'],
  });

/** Lending above the LTV cap: allowed only for users with loans.ltv_override, with a reason. */
export const ltvOverrideSchema = z.object({ reason: z.string().trim().min(5).max(500) });

function refineLoanItems(
  data: { commodityType: z.infer<typeof commodityType>; items: { purityId: number }[] },
  ctx: z.RefinementCtx
) {
  data.items.forEach((item, index) => {
    if (data.commodityType === 'gold' && !GOLD_PURITY_IDS.includes(item.purityId as (typeof GOLD_PURITY_IDS)[number])) {
      ctx.addIssue({
        code: 'custom',
        path: ['items', index, 'purityId'],
        message: 'Purity must be KDM 916, Ordinary, or Hallmark for gold loans',
      });
    }
  });
}

export const createLoanSchema = z
  .object({
    customerId: z.coerce.number().int().positive(),
    invoiceNo: z.coerce.number().int().positive(),
    loanDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    commodityType: commodityType,
    loanCondition: loanCondition,
    loanConditionDeadlineMonth: z.coerce.number().int().positive().optional().nullable(),
    conditionTimeType: z.coerce.number().int().min(1).max(4).optional().nullable(),
    loanCustomerType: loanCustomerType,
    loanAmount: z.coerce.number().positive(),
    loanAmountWords: z.string().trim().min(1).max(150),
    items: z.array(loanItemSchema).min(1),
    ltvOverride: ltvOverrideSchema.optional(),
    /// Locker the sealed packet goes into (vault)
    lockerNo: z.string().trim().max(60).optional(),
  })
  .superRefine((data, ctx) => {
    refineLoanItems(data, ctx);
    if (data.loanCondition === 'personal') {
      if (!data.loanConditionDeadlineMonth) {
        ctx.addIssue({
          code: 'custom',
          path: ['loanConditionDeadlineMonth'],
          message: 'Required for personal loan condition',
        });
      }
      if (!data.conditionTimeType) {
        ctx.addIssue({
          code: 'custom',
          path: ['conditionTimeType'],
          message: 'Required for personal loan condition',
        });
      }
    }
  });

export const updateLoanSchema = z
  .object({
    securityPin: z.string().min(1),
    invoiceNo: z.coerce.number().int().positive(),
    commodityType: commodityType,
    loanCondition: loanCondition,
    loanConditionDeadlineMonth: z.coerce.number().int().positive().optional().nullable(),
    conditionTimeType: z.coerce.number().int().min(1).max(4).optional().nullable(),
    loanCustomerType: loanCustomerType,
    loanAmount: z.coerce.number().positive(),
    interest: z.coerce.number().positive(),
    loanAmountWords: z.string().trim().min(1).max(150),
    items: z.array(loanItemSchema).min(1),
    ltvOverride: ltvOverrideSchema.optional(),
  })
  .superRefine((data, ctx) => {
    refineLoanItems(data, ctx);
    if (data.loanCondition === 'personal') {
      if (!data.loanConditionDeadlineMonth) {
        ctx.addIssue({
          code: 'custom',
          path: ['loanConditionDeadlineMonth'],
          message: 'Required for personal loan condition',
        });
      }
      if (!data.conditionTimeType) {
        ctx.addIssue({
          code: 'custom',
          path: ['conditionTimeType'],
          message: 'Required for personal loan condition',
        });
      }
    }
  });

export const deleteLoanSchema = z.object({
  securityPin: z.string().min(1),
  reason: z.string().trim().optional(),
});

export const listLoansQuerySchema = z.object({
  settlementStatus: z.coerce.number().int().min(0).max(2).default(0),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  search: z.string().trim().optional(),
  fatherHusbandName: z.string().trim().optional(),
  invoiceNo: z.coerce.number().int().positive().optional(),
  /** Open pledges by renew-by state (all dates): due today, overdue, ready for auction, at bank */
  due: z.enum(['due', 'overdue', 'auction', 'bank', 'followup']).optional(),
  /** One customer's pledges (all dates) */
  customerId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const calculateInterestQuerySchema = z.object({
  loanAmount: z.coerce.number().positive(),
  commodityType: commodityType,
  loanCustomerType: loanCustomerType,
});

export const valuationSchema = z.object({
  loanDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  commodityType: commodityType,
  loanAmount: z.coerce.number().min(0).optional(),
  items: z.array(loanItemSchema).min(1),
});

export const checkInvoiceQuerySchema = z.object({
  excludeLoanId: z.coerce.number().int().positive().optional(),
});

export type CreateLoanInput = z.infer<typeof createLoanSchema>;
export type UpdateLoanInput = z.infer<typeof updateLoanSchema>;
export type LoanItemInput = z.infer<typeof loanItemSchema>;
export type ValuationInput = z.infer<typeof valuationSchema>;
