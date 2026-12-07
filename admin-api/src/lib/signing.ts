import { createPrivateKey, sign, type KeyObject } from 'node:crypto';

/** Same canonical form as the ERP's licence/entitlement check (sorted keys, JSON). */
export function canonicalPayload(payload: unknown): Buffer {
  const sortKeys = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sortKeys)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]))
        : v;
  return Buffer.from(JSON.stringify(sortKeys(payload)), 'utf8');
}

let key: KeyObject | null = null;
export function setSigningKey(k: KeyObject | null) {
  key = k;
}

function signingKey(): KeyObject {
  if (key) return key;
  const pem = process.env.ENTITLEMENT_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!pem) throw new Error('ENTITLEMENT_PRIVATE_KEY is not set (npm run keys:generate)');
  key = createPrivateKey(pem);
  return key;
}

export function signPayload<T>(payload: T): { payload: T; signature: string } {
  return { payload, signature: sign(null, canonicalPayload(payload), signingKey()).toString('base64') };
}
