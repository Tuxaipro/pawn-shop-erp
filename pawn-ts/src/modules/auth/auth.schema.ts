import { z } from 'zod';
import { mobileSchema, mpinSchema } from '../../lib/login-credentials.js';

export const loginSchema = z.object({
  mobile: z.string().trim().min(1).max(20),
  mpin: z.string().min(1).max(10),
  /** Shop code (slug); needed only on the shared address, where the host does not name the shop. */
  shop: z.string().trim().toLowerCase().max(60).optional(),
});

const userRoleSchema = z.enum([
  'SUPER_ADMIN',
  'BRANCH_MANAGER',
  'CASHIER',
  'APPRAISER',
  'ACCOUNTANT',
  'AUDITOR',
]);

export const createUserSchema = z.object({
  mobileNo: mobileSchema,
  mpin: mpinSchema,
  name: z.string().min(1).max(200),
  role: userRoleSchema,
  branchId: z.number().int().positive().optional().nullable(),
  preferredLanguage: z.enum(['en', 'ta', 'ml', 'kn', 'te', 'hi']).optional(),
});

export const updateUserSchema = z.object({
  mobileNo: mobileSchema.optional(),
  name: z.string().min(1).max(200).optional(),
  role: userRoleSchema.optional(),
  branchId: z.number().int().positive().optional().nullable(),
  preferredLanguage: z.enum(['en', 'ta', 'ml', 'kn', 'te', 'hi']).optional(),
});

/** Owner sets (or resets) a staff member's MPIN; also clears a lock. */
export const setMpinSchema = z.object({ mpin: mpinSchema });

/** A signed-in user changes their own MPIN. */
export const changeOwnMpinSchema = z.object({
  currentMpin: z.string().min(1).max(10),
  newMpin: mpinSchema,
});

export const setUserActiveSchema = z.object({
  isActive: z.boolean(),
});
