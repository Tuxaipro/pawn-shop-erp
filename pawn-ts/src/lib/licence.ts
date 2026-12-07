import { createPublicKey, sign, verify, createPrivateKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * On-premise licence (skeleton).
 *
 * A licence is a JSON payload signed by Cyberzio with an Ed25519 private key that never
 * leaves Cyberzio. Installations only hold the public key, so they can check a licence but
 * cannot create one. File format (licence.json):
 *   { "payload": { ...LicencePayload }, "signature": "<base64>" }
 *
 * Enforcement (read-only mode after expiry + grace period) comes in a later phase; for now
 * the status is checked at start-up, logged, and reported by /health.
 */
export interface LicencePayload {
  licenceId: string;
  customerName: string;
  maxBranches: number;
  /** ISO date (YYYY-MM-DD); the licence is valid through this day. */
  expiresOn: string;
  /** Optional feature flags, e.g. ["auctions", "gl"]. */
  features?: string[];
}

export interface LicenceFile {
  payload: LicencePayload;
  signature: string;
}

export type LicenceStatus =
  | { state: 'not-required' }
  | { state: 'valid'; payload: LicencePayload; daysLeft: number }
  | { state: 'expired'; payload: LicencePayload; daysOver: number }
  | { state: 'invalid'; reason: string };

/** Stable byte form of the payload (sorted keys) so signing and checking agree. */
export function canonicalPayload(payload: LicencePayload): Buffer {
  const sortKeys = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sortKeys)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]))
        : v;
  return Buffer.from(JSON.stringify(sortKeys(payload)), 'utf8');
}

/** Cyberzio side: create a licence (scripts/licence-sign.ts). */
export function signLicence(payload: LicencePayload, privateKeyPem: string | KeyObject): LicenceFile {
  const key = typeof privateKeyPem === 'string' ? createPrivateKey(privateKeyPem) : privateKeyPem;
  const signature = sign(null, canonicalPayload(payload), key).toString('base64');
  return { payload, signature };
}

/** Installation side: check a licence against the public key. */
export function checkLicence(
  file: LicenceFile,
  publicKeyPem: string | KeyObject,
  today = new Date()
): LicenceStatus {
  try {
    const key = typeof publicKeyPem === 'string' ? createPublicKey(publicKeyPem) : publicKeyPem;
    const ok = verify(null, canonicalPayload(file.payload), key, Buffer.from(file.signature, 'base64'));
    if (!ok) return { state: 'invalid', reason: 'Signature does not match' };
  } catch (e) {
    return { state: 'invalid', reason: `Could not check signature: ${(e as Error).message}` };
  }
  const end = Date.parse(`${file.payload.expiresOn}T23:59:59.999Z`);
  if (Number.isNaN(end)) return { state: 'invalid', reason: 'Bad expiry date' };
  const dayMs = 86_400_000;
  const diff = end - today.getTime();
  return diff >= 0
    ? { state: 'valid', payload: file.payload, daysLeft: Math.floor(diff / dayMs) }
    : { state: 'expired', payload: file.payload, daysOver: Math.ceil(-diff / dayMs) };
}

let cached: LicenceStatus | null = null;

/** Reads LICENCE_FILE and LICENCE_PUBLIC_KEY (PEM). Only on-premise installs need a licence. */
export function loadLicenceStatus(onPrem: boolean): LicenceStatus {
  if (!onPrem) return (cached = { state: 'not-required' });
  const path = process.env.LICENCE_FILE ?? './licence.json';
  const publicKey = process.env.LICENCE_PUBLIC_KEY?.replace(/\\n/g, '\n');
  if (!publicKey) return (cached = { state: 'invalid', reason: 'LICENCE_PUBLIC_KEY is not set' });
  try {
    const file = JSON.parse(readFileSync(path, 'utf8')) as LicenceFile;
    return (cached = checkLicence(file, publicKey));
  } catch (e) {
    return (cached = { state: 'invalid', reason: `Cannot read licence file ${path}: ${(e as Error).message}` });
  }
}

export function getLicenceStatus(): LicenceStatus | null {
  return cached;
}
