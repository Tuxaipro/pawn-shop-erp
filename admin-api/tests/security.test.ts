import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { base32Encode, totpCode, verifyTotp } from '../src/lib/totp.js';
import { canonicalPayload, setSigningKey, signPayload } from '../src/lib/signing.js';
import { cashfree, razorpay } from '../src/billing/gateway.js';
import { normalizeMobile, slugify } from '../src/modules/public.routes.js';
import { generateMpin, isValidMpin, lockedMessage, mpinProblem } from '../src/lib/mpin.js';

describe('2-step sign-in codes', () => {
  it('matches the RFC 6238 test vector', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(totpCode(secret, 59_000, 30, 8)).toBe('94287082');
    expect(totpCode(secret, 1111111109_000, 30, 8)).toBe('07081804');
  });
  it('accepts one step of clock drift, not more', () => {
    const secret = base32Encode(Buffer.from('abcdefghijabcdefghij'));
    const now = 1_800_000_000_000;
    expect(verifyTotp(secret, totpCode(secret, now - 30_000), now)).toBe(true);
    expect(verifyTotp(secret, totpCode(secret, now - 90_000), now)).toBe(false);
    expect(verifyTotp(secret, 'abcdef', now)).toBe(false);
  });
});

describe('signed entitlements', () => {
  it('the ERP can verify what the control plane signs', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    setSigningKey(privateKey);
    const f = signPayload({ tenantSlug: 'x', features: ['upi'], maxBranches: 2 });
    expect(verify(null, canonicalPayload(f.payload), publicKey, Buffer.from(f.signature, 'base64'))).toBe(true);
    expect(verify(null, canonicalPayload({ ...f.payload, maxBranches: 9 }), publicKey, Buffer.from(f.signature, 'base64'))).toBe(false);
  });
});

describe('gateway webhooks', () => {
  it('Razorpay: token and payment events', () => {
    const tok = JSON.stringify({ event: 'token.confirmed', payload: { token: { entity: { id: 'token_1', customer_id: 'cust_1', max_amount: 500000, expired_at: 1900000000 } } } });
    expect(razorpay.parseWebhook(tok, { 'x-razorpay-event-id': 'evt1' })).toMatchObject({ eventId: 'evt1', kind: 'mandate_active', mandateId: 'token_1', maxAmount: 5000 });
    const pay = JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_1', amount: 309800, notes: { receipt: 'PR-2026-0002' }, error_description: 'Insufficient balance' } } } });
    expect(razorpay.parseWebhook(pay, {})).toMatchObject({ kind: 'payment_failed', receiptNumber: 'PR-2026-0002', reason: 'Insufficient balance' });
    const link = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { reference_id: 'PR-2026-0009' } }, payment: { entity: { id: 'pay_9', amount: 1 } } } });
    expect(razorpay.parseWebhook(link, {})).toMatchObject({ kind: 'payment_success', receiptNumber: 'PR-2026-0009' });
  });
  it('Cashfree: subscription and payment events', () => {
    const st = JSON.stringify({ type: 'SUBSCRIPTION_STATUS_CHANGED', data: { subscription_details: { subscription_id: 'PE-1-ab', subscription_status: 'CUSTOMER_CANCELLED' } } });
    expect(cashfree.parseWebhook(st, {})).toMatchObject({ kind: 'mandate_revoked', mandateId: 'PE-1-ab' });
    const ok = JSON.stringify({ type: 'SUBSCRIPTION_PAYMENT_SUCCESS', data: { payment_id: 'PR-2026-0003', cf_payment_id: 'cf1', payment_amount: 999 } });
    expect(cashfree.parseWebhook(ok, {})).toMatchObject({ kind: 'payment_success', receiptNumber: 'PR-2026-0003' });
  });
});

describe('signup helpers', () => {
  it('shop ids and mobile numbers', () => {
    expect(slugify('Sri Lakshmi Gold Finance')).toBe('sri-lakshmi-gold-finance');
    expect(slugify('ஸ்ரீ')).toMatch(/^shop-/);
    expect(normalizeMobile('+91 98765-43210')).toBe('9876543210');
    expect(normalizeMobile('123')).toBeNull();
  });
});

describe('mobile + MPIN sign-in rules', () => {
  it('normalises Indian mobile numbers', () => {
    expect(normalizeMobile('919876543210')).toBe('9876543210');
    expect(normalizeMobile('09876543210')).toBe('9876543210');
    expect(normalizeMobile('5876543210')).toBeNull();
  });
  it('accepts 6 digits, rejects repeats and straight sequences', () => {
    expect(mpinProblem('246810')).toBeNull();
    expect(mpinProblem('12345')).not.toBeNull();
    expect(mpinProblem('12a456')).not.toBeNull();
    expect(mpinProblem('111111')).not.toBeNull();
    expect(mpinProblem('123456')).not.toBeNull();
    expect(mpinProblem('654321')).not.toBeNull();
    expect(mpinProblem('345678')).not.toBeNull();
  });
  it('generated MPINs always pass the rules', () => {
    for (let i = 0; i < 200; i++) expect(isValidMpin(generateMpin())).toBe(true);
  });
  it('lock message gives the time to try again', () => {
    expect(lockedMessage(new Date('2026-12-07T10:00:00Z'))).toBe('Too many wrong tries. Try again after 15:30');
  });
});
