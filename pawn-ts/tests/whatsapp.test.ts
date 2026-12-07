import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { quietHoursResume, RETRY_DELAYS_MIN } from '../src/modules/notifications/notification.service.js';
import { renderTemplate, waLanguageFor } from '../src/modules/notifications/templates.js';
import { toWhatsAppNumber, verifyMetaSignature } from '../src/modules/notifications/whatsapp-provider.js';
import { parseWebhook } from '../src/modules/notifications/whatsapp-webhook.js';

describe('WhatsApp helpers', () => {
  it('formats Indian numbers for WhatsApp', () => {
    expect(toWhatsAppNumber('98765 43210')).toBe('919876543210');
    expect(toWhatsAppNumber('+91-9876543210')).toBe('919876543210');
    expect(toWhatsAppNumber('09876543210')).toBe('919876543210');
    expect(toWhatsAppNumber('04552250369')).toBeNull(); // landline
    expect(toWhatsAppNumber('')).toBeNull();
  });

  it('renders Tamil templates with parameters', () => {
    expect(renderTemplate('{shop_name}: ரசீது {receipt_no} – ₹{amount}', { shop_name: 'கபிலன்', receipt_no: 501, amount: 1800 })).toBe(
      'கபிலன்: ரசீது 501 – ₹1800'
    );
  });

  it('falls back to English for languages without approved templates', () => {
    expect(waLanguageFor('ta')).toBe('ta');
    expect(waLanguageFor('hi')).toBe('en');
  });

  it('defers sends during quiet hours (20:00-09:00 IST)', () => {
    // 21:30 IST = 16:00 UTC -> resume next day 09:00 IST = 03:30 UTC
    expect(quietHoursResume(new Date('2026-11-27T16:00:00Z'))?.toISOString()).toBe('2026-11-28T03:30:00.000Z');
    // 07:00 IST = 01:30 UTC -> same day 09:00 IST
    expect(quietHoursResume(new Date('2026-11-27T01:30:00Z'))?.toISOString()).toBe('2026-11-27T03:30:00.000Z');
    // 11:00 IST -> allowed
    expect(quietHoursResume(new Date('2026-11-27T05:30:00Z'))).toBeNull();
  });

  it('backs off 1, 5, 30 minutes then gives up', () => {
    expect(RETRY_DELAYS_MIN).toEqual([1, 5, 30]);
  });

  it('accepts only correctly signed webhooks', () => {
    const body = Buffer.from('{"entry":[]}');
    const sig = 'sha256=' + createHmac('sha256', 'app-secret').update(body).digest('hex');
    expect(verifyMetaSignature(body, sig, 'app-secret')).toBe(true);
    expect(verifyMetaSignature(body, sig, 'other')).toBe(false);
    expect(verifyMetaSignature(Buffer.from('{"entry":[1]}'), sig, 'app-secret')).toBe(false);
    expect(verifyMetaSignature(body, undefined, 'app-secret')).toBe(false);
  });

  it('parses delivery statuses and replies', () => {
    const parsed = parseWebhook({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: '111' },
                statuses: [{ id: 'wamid.1', status: 'read', timestamp: '1795700000' }],
                messages: [{ from: '919876543210', type: 'text', text: { body: 'STOP' } }],
              },
            },
          ],
        },
      ],
    });
    expect(parsed.statuses).toEqual([{ phoneNumberId: '111', messageId: 'wamid.1', status: 'read', timestamp: 1795700000, error: undefined }]);
    expect(parsed.messages).toEqual([{ phoneNumberId: '111', from: '919876543210', text: 'STOP' }]);
  });
});
