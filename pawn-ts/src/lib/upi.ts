import { randomInt } from 'node:crypto';

/** name@bank: 2-256 characters before @ (letters, digits, . - _), 2-64 letters after. */
const VPA_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

export function normalizeVpa(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidVpa(raw: string): boolean {
  return VPA_RE.test(normalizeVpa(raw));
}

/** Bank reference of a UPI credit: usually 12 digits; some banks show letters too. */
export function normalizeUtr(raw: string): string | null {
  const v = raw.replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9]{6,30}$/.test(v) ? v : null;
}

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

/** Short code put in the UPI note and transaction reference, e.g. "P7K2M9". */
export function makeRefCode(length = 6): string {
  let s = 'P';
  for (let i = 1; i < length; i++) s += REF_ALPHABET[randomInt(REF_ALPHABET.length)];
  return s;
}

export interface UpiLinkInput {
  vpa: string;
  payeeName: string;
  amount: number;
  /** Shown in the payer's app; some apps drop it, so matching never relies on it alone */
  note: string;
  refCode: string;
}

/** upi://pay link (NPCI deep link). The same input always gives the same link. */
export function buildUpiLink(i: UpiLinkInput): string {
  const params: [string, string][] = [
    ['pa', normalizeVpa(i.vpa)],
    ['pn', i.payeeName.trim().slice(0, 50)],
    ['am', i.amount.toFixed(2)],
    ['cu', 'INR'],
    ['tn', i.note.slice(0, 80)],
    ['tr', i.refCode],
  ];
  return 'upi://pay?' + params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}
