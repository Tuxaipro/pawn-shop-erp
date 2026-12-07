import { z } from 'zod';

export const branchProfileSchema = z.object({
  name: z.string().min(1).max(100),
  address: z.string().max(250).optional(),
  landline: z.string().max(30).optional(),
  phone: z.string().max(20).optional(),
  whatsapp: z.string().max(20).optional(),
  /// State for registers and the pawn ticket layout
  state: z.enum(['TN', 'KL', 'KA', 'AP']).nullable().optional(),
  licenceNo: z.string().trim().max(60).nullable().optional(),
  licenceExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  /// Statutory maximum interest, % per month
  interestCapMonthly: z.number().min(0).max(10).nullable().optional(),
  receiptLanguage: z.enum(['en', 'ta', 'ml', 'kn', 'te', 'hi']).nullable().optional(),
});

export const createBranchSchema = branchProfileSchema.extend({
  code: z.string().min(1).max(20),
});

export const updateBranchSchema = branchProfileSchema.partial().extend({
  name: z.string().min(1).max(100).optional(),
  isActive: z.boolean().optional(),
});
