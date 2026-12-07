/**
 * Staff sign in with a mobile number and a 6-digit MPIN (no email, no passwords).
 */
import bcrypt from 'bcryptjs';
import { z } from 'zod';

/** Wrong MPINs in a row before the login is locked, and for how long. */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

/**
 * 10-digit Indian mobile from what staff type: spaces, dashes, +91, 91 or a leading 0 are
 * removed. Returns null when it is not a valid Indian mobile number.
 */
export function normalizeMobile(input: string | null | undefined): string | null {
  let d = String(input ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

/** Why an MPIN is not allowed, or null when it is fine. */
export function mpinProblem(mpin: string): string | null {
  if (!/^\d{6}$/.test(mpin)) return 'MPIN must be exactly 6 digits';
  if (/^(\d)\1{5}$/.test(mpin)) return 'MPIN cannot be the same digit six times';
  const digits = [...mpin].map(Number);
  const step = digits[1]! - digits[0]!;
  if ((step === 1 || step === -1) && digits.every((d, i) => i === 0 || d - digits[i - 1]! === step)) {
    return 'MPIN cannot be a straight sequence like 123456';
  }
  return null;
}

export const mobileSchema = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const m = normalizeMobile(v);
    if (!m) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid 10-digit mobile number' });
      return z.NEVER;
    }
    return m;
  });

export const mpinSchema = z.string().superRefine((v, ctx) => {
  const p = mpinProblem(v);
  if (p) ctx.addIssue({ code: z.ZodIssueCode.custom, message: p });
});

export const hashMpin = (mpin: string) => bcrypt.hash(mpin, 10);
export const checkMpin = (mpin: string, hash: string | null | undefined) =>
  hash ? bcrypt.compare(mpin, hash) : Promise.resolve(false);
