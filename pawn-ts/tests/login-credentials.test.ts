import { describe, expect, it } from 'vitest';
import { checkMpin, hashMpin, mpinProblem, normalizeMobile } from '../src/lib/login-credentials.js';
import { createUserSchema, loginSchema } from '../src/modules/auth/auth.schema.js';

describe('mobile + MPIN sign-in', () => {
  it('reads mobile numbers in common formats', () => {
    expect(normalizeMobile('98765 43210')).toBe('9876543210');
    expect(normalizeMobile('+91 98765-43210')).toBe('9876543210');
    expect(normalizeMobile('09876543210')).toBe('9876543210');
    expect(normalizeMobile('5876543210')).toBeNull();
    expect(normalizeMobile('98765')).toBeNull();
  });

  it('MPIN is 6 digits and not easy to guess', () => {
    expect(mpinProblem('482916')).toBeNull();
    expect(mpinProblem('12345')).not.toBeNull();
    expect(mpinProblem('12a456')).not.toBeNull();
    expect(mpinProblem('111111')).not.toBeNull();
    expect(mpinProblem('123456')).not.toBeNull();
    expect(mpinProblem('654321')).not.toBeNull();
  });

  it('hashes and checks an MPIN', async () => {
    const hash = await hashMpin('482916');
    expect(hash).not.toContain('482916');
    expect(await checkMpin('482916', hash)).toBe(true);
    expect(await checkMpin('482917', hash)).toBe(false);
  });

  it('login and new staff forms take mobile + MPIN, not email', () => {
    expect(loginSchema.safeParse({ mobile: '9876543210', mpin: '482916' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@b.in', password: 'x' }).success).toBe(false);
    const u = createUserSchema.parse({ mobileNo: '+91 98765 43210', mpin: '482916', name: 'Priya', role: 'CASHIER' });
    expect(u.mobileNo).toBe('9876543210');
    expect(createUserSchema.safeParse({ mobileNo: '9876543210', mpin: '111111', name: 'Priya', role: 'CASHIER' }).success).toBe(false);
  });
});
