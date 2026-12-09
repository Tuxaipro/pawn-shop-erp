import { describe, expect, it } from 'vitest';
import { sanitizeBody } from '../src/middleware/audit.js';

describe('audit log body redaction', () => {
  it('hides PINs, passwords, tokens and Aadhaar at any depth', () => {
    const out = sanitizeBody({
      securityPin: '123456',
      mpin: '000111',
      newMpin: '111111',
      password: 'x',
      accessToken: 'EAAG...',
      appSecret: 's',
      aadhaarNo: '123412341234',
      otp: '000000',
      customer: { aadhaarNumber: '999988887777', name: 'Ravi' },
      items: [{ loanId: 1, depositAmount: 100 }],
      shopCode: 'demo-business',
      amountRepaid: 71700.27,
    }) as Record<string, unknown>;
    for (const k of ['securityPin', 'mpin', 'newMpin', 'password', 'accessToken', 'appSecret', 'aadhaarNo', 'otp']) {
      expect(out[k]).toBe('[redacted]');
    }
    expect(out.customer).toEqual({ aadhaarNumber: '[redacted]', name: 'Ravi' });
    expect(out.items).toEqual([{ loanId: 1, depositAmount: 100 }]);
    expect(out.shopCode).toBe('demo-business');
    expect(out.amountRepaid).toBe(71700.27);
  });
});
