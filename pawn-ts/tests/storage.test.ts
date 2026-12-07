import { describe, expect, it } from 'vitest';
import {
  buildCustomerPhotoKey,
  buildKycKey,
  getFileUrl,
  resolveLocalPath,
  signLocalKey,
  verifyLocalSignature,
} from '../src/lib/storage.js';

describe('storage keys', () => {
  it('builds a unique customer photo path', () => {
    const a = buildCustomerPhotoKey(42, 'image/jpeg');
    const b = buildCustomerPhotoKey(42, 'image/jpeg');
    expect(a).toMatch(/^customers\/42\/photo-[0-9a-f-]+\.jpg$/);
    expect(a).not.toBe(b);
  });

  it('prefixes keys with the tenant when given', () => {
    expect(buildCustomerPhotoKey(42, 'image/png', 7)).toMatch(/^tenants\/7\/customers\/42\/photo-/);
  });

  it('builds kyc document path with type prefix', () => {
    const key = buildKycKey(42, 'aadhaar', 'application/pdf');
    expect(key).toMatch(/^customers\/42\/kyc\/aadhaar-/);
    expect(key.endsWith('.pdf')).toBe(true);
  });
});

describe('signed local file links', () => {
  const key = 'customers/42/photo-abc.jpg';

  it('accepts a valid, unexpired signature', () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    expect(verifyLocalSignature(key, exp, signLocalKey(key, exp))).toBe(true);
  });

  it('rejects an expired link', () => {
    const exp = Math.floor(Date.now() / 1000) - 1;
    expect(verifyLocalSignature(key, exp, signLocalKey(key, exp))).toBe(false);
  });

  it('rejects a signature for a different key', () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    expect(verifyLocalSignature('customers/43/photo-abc.jpg', exp, signLocalKey(key, exp))).toBe(false);
  });

  it('rejects a tampered expiry', () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    expect(verifyLocalSignature(key, exp + 3600, signLocalKey(key, exp))).toBe(false);
  });

  it('getFileUrl returns a signed link', async () => {
    const url = await getFileUrl(key);
    expect(url).toMatch(/\?exp=\d+&sig=[0-9a-f]+$/);
  });

  it('blocks path traversal', () => {
    expect(resolveLocalPath('../../etc/passwd')).toBeNull();
  });
});
