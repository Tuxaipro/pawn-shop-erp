import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildUpiLink, isValidVpa, makeRefCode, normalizeUtr } from '../src/lib/upi.js';
import { signRequest, verifySignature } from '../src/lib/internal-auth.js';
import { verifyEntitlements, type EntitlementPayload } from '../src/lib/entitlements.js';
import { canonicalPayload, type LicencePayload } from '../src/lib/licence.js';
import { normalizeMobile } from '../src/modules/portal/portal.service.js';
import { signPortalToken, verifyPortalToken, verifyToken } from '../src/lib/jwt.js';

describe('UPI QR', () => {
  const input = { vpa: 'KabilanPawn@okaxis', payeeName: 'Kabilan Pawn Shop', amount: 1800, note: 'Receipt 10431 P7K2M9', refCode: 'P7K2M9' };
  it('same intent, same QR payload', () => {
    expect(buildUpiLink(input)).toBe(buildUpiLink({ ...input }));
    expect(buildUpiLink(input)).toBe(
      'upi://pay?pa=kabilanpawn%40okaxis&pn=Kabilan%20Pawn%20Shop&am=1800.00&cu=INR&tn=Receipt%2010431%20P7K2M9&tr=P7K2M9'
    );
  });
  it('checks UPI ids and UTRs', () => {
    expect(isValidVpa('shop.name@okhdfcbank')).toBe(true);
    expect(isValidVpa('shop name@bank')).toBe(false);
    expect(isValidVpa('shop@')).toBe(false);
    expect(normalizeUtr(' 4321 9876 5432 ')).toBe('432198765432');
    expect(normalizeUtr('12')).toBeNull();
  });
  it('reference codes are short and unambiguous', () => {
    const codes = new Set(Array.from({ length: 500 }, () => makeRefCode()));
    expect(codes.size).toBeGreaterThan(495);
    for (const c of codes) expect(c).toMatch(/^P[A-HJ-NP-Z2-9]{5}$/);
  });
});

describe('control plane calls', () => {
  const secret = 'x'.repeat(40);
  it('accepts a fresh signature and refuses changed, stale or foreign ones', () => {
    const now = Date.now();
    const h = signRequest(secret, 'POST', '/api/v1/internal/tenants', '{"a":1}', now);
    expect(verifySignature(secret, h, 'POST', '/api/v1/internal/tenants', '{"a":1}', now)).toBe(true);
    expect(verifySignature(secret, h, 'POST', '/api/v1/internal/tenants', '{"a":2}', now)).toBe(false);
    expect(verifySignature(secret, h, 'GET', '/api/v1/internal/tenants', '{"a":1}', now)).toBe(false);
    expect(verifySignature(secret, h, 'POST', '/api/v1/internal/tenants', '{"a":1}', now + 6 * 60_000)).toBe(false);
    expect(verifySignature('y'.repeat(40), h, 'POST', '/api/v1/internal/tenants', '{"a":1}', now)).toBe(false);
    expect(verifySignature(secret, undefined, 'POST', '/x', '', now)).toBe(false);
  });

  it('entitlements must carry Cyberzio’s signature', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const payload: EntitlementPayload = {
      tenantSlug: 'kabilan',
      plan: 'business',
      status: 'active',
      maxBranches: 3,
      maxStaff: null,
      features: ['upi', 'portal'],
      issuedAt: '2026-11-27T10:00:00.000Z',
      expiresAt: '2026-11-29T10:00:00.000Z',
    };
    const signature = sign(null, canonicalPayload(payload as unknown as LicencePayload), privateKey).toString('base64');
    expect(verifyEntitlements({ payload, signature }, publicKey)).toBe(true);
    expect(verifyEntitlements({ payload: { ...payload, maxBranches: 99 }, signature }, publicKey)).toBe(false);
    expect(verifyEntitlements({ payload, signature }, null)).toBe(false);
  });
});

describe('customer portal', () => {
  it('accepts Indian mobile numbers in common forms', () => {
    expect(normalizeMobile('+91 98765 43210')).toBe('9876543210');
    expect(normalizeMobile('09876543210')).toBe('9876543210');
    expect(normalizeMobile('12345')).toBeNull();
    expect(normalizeMobile('5876543210')).toBeNull();
  });
  it('a portal token is never accepted as a staff token', () => {
    const t = signPortalToken({ tenantId: 1, mobile: '9876543210', customerIds: [1] });
    expect(verifyPortalToken(t).customerIds).toEqual([1]);
    expect(() => verifyToken(t)).toThrow();
  });
});

describe('amount due today', async () => {
  const { splitDue } = await import('../src/modules/upi/upi.service.js');
  it('interest already paid is not asked for again', () => {
    const calc = { netPayable: 10000, interestAmount: 125, penalInterest: 0, advanceInterestCredit: 0 };
    expect(splitDue(calc, 10000, 125)).toEqual({ closure: 10000, interest: 0, principal: 10000 });
    expect(splitDue({ ...calc, netPayable: 10125 }, 10000, 0)).toEqual({ closure: 10125, interest: 125, principal: 10000 });
  });
  it('penal interest counts; advance interest is credited', () => {
    expect(splitDue({ netPayable: 10300, interestAmount: 400, penalInterest: 100, advanceInterestCredit: 200 }, 10000, 0).interest).toBe(300);
  });
});
