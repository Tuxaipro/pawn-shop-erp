import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkLicence, signLicence, type LicencePayload } from '../src/lib/licence.js';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const payload: LicencePayload = {
  licenceId: 'LIC-1',
  customerName: 'Test Bankers',
  maxBranches: 2,
  expiresOn: '2027-03-31',
};

describe('on-premise licence', () => {
  it('accepts a licence signed with the matching key', () => {
    const status = checkLicence(signLicence(payload, privateKey), publicKey, new Date('2027-03-01'));
    expect(status).toMatchObject({ state: 'valid', daysLeft: 30 });
  });

  it('reports expiry', () => {
    const status = checkLicence(signLicence(payload, privateKey), publicKey, new Date('2027-04-02T12:00:00Z'));
    expect(status).toMatchObject({ state: 'expired', daysOver: 2 });
  });

  it('rejects a tampered licence', () => {
    const file = signLicence(payload, privateKey);
    file.payload = { ...file.payload, maxBranches: 50 };
    expect(checkLicence(file, publicKey).state).toBe('invalid');
  });

  it('rejects a licence signed by another key', () => {
    const other = generateKeyPairSync('ed25519');
    expect(checkLicence(signLicence(payload, other.privateKey), publicKey).state).toBe('invalid');
  });

  it('does not depend on key order in the payload', () => {
    const file = signLicence(payload, privateKey);
    const reordered = { ...file, payload: { expiresOn: payload.expiresOn, maxBranches: 2, customerName: 'Test Bankers', licenceId: 'LIC-1' } };
    expect(checkLicence(reordered, publicKey, new Date('2027-01-01')).state).toBe('valid');
  });
});
