import bcrypt from 'bcryptjs';
import { randomInt } from 'node:crypto';

/**
 * Sign-in is mobile number + 6-digit MPIN everywhere (admin team, shop owners). No email.
 */

/** Indian 10-digit mobile: strips non-digits, a leading 91 (12 digits) or 0 (11 digits). */
export function normalizeMobile(raw: string): string | null {
  const d = raw.replace(/\D/g, '');
  const ten = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d;
  return /^[6-9]\d{9}$/.test(ten) ? ten : null;
}

/** null when the MPIN is acceptable, otherwise the reason. */
export function mpinProblem(mpin: string): string | null {
  if (!/^\d{6}$/.test(mpin)) return 'MPIN must be exactly 6 digits';
  if (/^(\d)\1{5}$/.test(mpin)) return 'MPIN cannot be the same digit six times';
  const d = [...mpin].map(Number);
  const steps = d.slice(1).map((v, i) => v - d[i]);
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return 'MPIN cannot be a straight sequence like 123456';
  return null;
}

export function isValidMpin(mpin: string) {
  return mpinProblem(mpin) === null;
}

/** A random MPIN that passes the rules (shown once to the person who creates it). */
export function generateMpin(): string {
  for (;;) {
    const m = String(randomInt(0, 1_000_000)).padStart(6, '0');
    if (isValidMpin(m)) return m;
  }
}

/** bcrypt, cost 10 (the shop ERP verifies the same hash). */
export function hashMpin(mpin: string) {
  return bcrypt.hash(mpin, 10);
}

export const MPIN_MAX_TRIES = 5;
export const MPIN_LOCK_MINUTES = 15;

/** "Try again after HH:MM" in India time. */
export function lockedMessage(until: Date) {
  const t = until.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
  return `Too many wrong tries. Try again after ${t}`;
}
