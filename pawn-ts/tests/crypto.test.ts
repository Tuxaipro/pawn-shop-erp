import { afterEach, describe, expect, it } from 'vitest';
import { aadhaarColumns, decryptField, encryptField, keyedHash, maskAadhaar, resetEncryptionKeyCache } from '../src/lib/crypto.js';

afterEach(() => {
  delete process.env.DATA_ENCRYPTION_KEY;
  resetEncryptionKeyCache();
});

describe('field encryption', () => {
  it('round-trips and never stores the plain value', () => {
    const enc = encryptField('123412341234');
    expect(enc).not.toContain('1234123');
    expect(decryptField(enc)).toBe('123412341234');
    expect(encryptField('123412341234')).not.toBe(enc); // random IV
  });

  it('detects tampering', () => {
    const [v, iv, tag, ct] = encryptField('secret').split(':');
    const flipped = Buffer.from(ct, 'base64');
    flipped[0] ^= 1;
    expect(() => decryptField([v, iv, tag, flipped.toString('base64')].join(':'))).toThrow();
  });

  it('a different key cannot decrypt', () => {
    process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
    resetEncryptionKeyCache();
    const enc = encryptField('x');
    process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 8).toString('base64');
    resetEncryptionKeyCache();
    expect(() => decryptField(enc)).toThrow();
  });

  it('rejects a key of the wrong length', () => {
    process.env.DATA_ENCRYPTION_KEY = 'short';
    resetEncryptionKeyCache();
    expect(() => encryptField('x')).toThrow(/32 bytes/);
  });
});

describe('Aadhaar columns', () => {
  it('blanks the plain column, keeps last 4 and a hash', () => {
    const c = aadhaarColumns('1234 5678 9012');
    expect(c.aadhaarNo).toBe('');
    expect(c.aadhaarLast4).toBe('9012');
    expect(decryptField(c.aadhaarEnc!)).toBe('123456789012');
    expect(c.aadhaarHash).toBe(keyedHash('123456789012', 'aadhaar'));
    expect(maskAadhaar(c.aadhaarLast4)).toBe('XXXX XXXX 9012');
  });

  it('clears everything for an empty value', () => {
    expect(aadhaarColumns('')).toEqual({ aadhaarNo: '', aadhaarEnc: null, aadhaarLast4: '', aadhaarHash: null });
  });
});
