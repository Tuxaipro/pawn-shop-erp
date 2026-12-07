import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

/**
 * Field encryption for sensitive values (Aadhaar numbers, WhatsApp access tokens).
 *
 * AES-256-GCM with a key held outside the database: DATA_ENCRYPTION_KEY, 32 bytes as
 * base64 or 64 hex characters (generate with: openssl rand -base64 32).
 * Stored format: "v1:<iv>:<tag>:<ciphertext>" (base64 parts), so the key can be rotated later.
 */
const VERSION = 'v1';

let cachedKey: Buffer | null = null;

function loadKey(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('DATA_ENCRYPTION_KEY must be set in production (openssl rand -base64 32)');
    }
    // Development only: a fixed key so local data stays readable between restarts.
    cachedKey = createHash('sha256').update('pawn-erp-dev-only-encryption-key').digest();
    return cachedKey;
  }
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must decode to exactly 32 bytes');
  cachedKey = key;
  return key;
}

/** For tests: forget the cached key after changing DATA_ENCRYPTION_KEY. */
export function resetEncryptionKeyCache() {
  cachedKey = null;
}

export function encryptField(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', loadKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), ct.toString('base64')].join(':');
}

export function decryptField(stored: string): string {
  const [version, iv, tag, ct] = stored.split(':');
  if (version !== VERSION || !iv || !tag || ct === undefined) throw new Error('Unknown encrypted value format');
  const decipher = createDecipheriv('aes-256-gcm', loadKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
}

export function isEncrypted(value: string | null | undefined): boolean {
  return !!value && value.startsWith(`${VERSION}:`);
}

/** Deterministic keyed hash for equality lookups (e.g. duplicate Aadhaar), never reversible. */
export function keyedHash(value: string, purpose: string): string {
  const k = createHmac('sha256', loadKey()).update(`purpose:${purpose}`).digest();
  return createHmac('sha256', k).update(value).digest('hex');
}

// ─── Aadhaar helpers ───────────────────────────────────────────────────────

export function normalizeAadhaar(v: string): string {
  return v.replace(/\D/g, '');
}

export function maskAadhaar(last4: string | null | undefined): string {
  return last4 ? `XXXX XXXX ${last4}` : '';
}

/** Columns to store for an Aadhaar number ('' clears it). The plain column is always blanked. */
export function aadhaarColumns(input: string) {
  const digits = normalizeAadhaar(input);
  if (!digits) return { aadhaarNo: '', aadhaarEnc: null, aadhaarLast4: '', aadhaarHash: null };
  return {
    aadhaarNo: '',
    aadhaarEnc: encryptField(digits),
    aadhaarLast4: digits.slice(-4),
    aadhaarHash: keyedHash(digits, 'aadhaar'),
  };
}
