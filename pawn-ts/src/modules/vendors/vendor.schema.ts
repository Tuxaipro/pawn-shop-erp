import { z } from 'zod';
import { isValidGstin } from '../../lib/gst.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const vendorFields = {
  name: z.string().trim().min(1).max(200),
  mobileNo: z
    .string()
    .trim()
    .regex(/^(\d{10})?$/, 'Mobile number must be 10 digits')
    .optional(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((g) => g === '' || isValidGstin(g), 'Invalid GSTIN')
    .optional(),
  address: z.string().trim().max(500).optional(),
  openingBalance: z.number().min(0).optional(),
};

export const createVendorSchema = z.object({
  ...vendorFields,
  branchId: z.number().int().positive().optional(),
});

export const updateVendorSchema = z.object({
  name: vendorFields.name.optional(),
  mobileNo: vendorFields.mobileNo,
  gstin: vendorFields.gstin,
  address: vendorFields.address,
  openingBalance: vendorFields.openingBalance,
});

export const setActiveSchema = z.object({ isActive: z.boolean() });

export const vendorBillSchema = z.object({
  txnDate: isoDate,
  amount: z.number().positive(),
  reference: z.string().trim().max(100).optional(),
  description: z.string().trim().max(500).optional(),
});

export const vendorPaymentSchema = vendorBillSchema.extend({
  paymentMode: z.enum(['cash', 'bank', 'upi']),
});

export const listVendorsQuerySchema = z.object({
  includeInactive: z
    .enum(['0', '1', 'true', 'false'])
    .optional()
    .transform((v) => v === '1' || v === 'true'),
});

export const ledgerQuerySchema = z.object({
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
});

/** Correcting a bill or payment: the kind cannot change; payment mode only for payments. */
export const updateVendorTxnSchema = vendorBillSchema.extend({
  paymentMode: z.enum(['cash', 'bank', 'upi']).optional(),
});

export const cashAvailableQuerySchema = z.object({
  date: isoDate,
});
