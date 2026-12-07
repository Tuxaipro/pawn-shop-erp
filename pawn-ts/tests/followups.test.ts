import { afterEach, describe, expect, it } from 'vitest';
import { matchStatement, parseAmount, parseBankDate, readStatement, upiRefs } from '../src/lib/bank-statement.js';
import { isValidEmail, textToHtml } from '../src/lib/email.js';
import { maskMobile } from '../src/lib/pawn-ticket-pdf.js';
import { portalUrl, shopAppUrl, slugFromHost, usesSubdomains } from '../src/lib/shop-host.js';
import { DEFAULT_TEMPLATES, EMAIL_SUBJECTS, emailSubjectFor } from '../src/modules/notifications/templates.js';

describe('shop web addresses', () => {
  const old = process.env.ERP_APP_URL;
  afterEach(() => {
    process.env.ERP_APP_URL = old;
  });

  it('one address for every shop', () => {
    process.env.ERP_APP_URL = 'https://app.example.in/';
    expect(usesSubdomains()).toBe(false);
    expect(shopAppUrl('lakshmi')).toBe('https://app.example.in');
    expect(portalUrl('lakshmi')).toBe('https://app.example.in/p/lakshmi');
    expect(slugFromHost('lakshmi.example.in')).toBeNull();
  });

  it('each shop on its own sub-domain', () => {
    process.env.ERP_APP_URL = 'https://{slug}.example.in';
    expect(usesSubdomains()).toBe(true);
    expect(portalUrl('lakshmi')).toBe('https://lakshmi.example.in/p');
    expect(slugFromHost('lakshmi.example.in')).toBe('lakshmi');
    expect(slugFromHost('Lakshmi.Example.in:443')).toBe('lakshmi');
    expect(slugFromHost('www.example.in')).toBeNull();
    expect(slugFromHost('a.b.example.in')).toBeNull();
    expect(slugFromHost('lakshmi.example.in.evil.com')).toBeNull();
    expect(slugFromHost('example.in')).toBeNull();
  });

  it('dev sub-domains on localhost', () => {
    process.env.ERP_APP_URL = 'http://{slug}.localhost:5174';
    expect(slugFromHost('demo.localhost:5174')).toBe('demo');
    expect(portalUrl('demo')).toBe('http://demo.localhost:5174/p');
  });
});

describe('bank statement', () => {
  it('reads amounts and Indian bank dates', () => {
    expect(parseAmount('1,234.50')).toBe(1234.5);
    expect(parseAmount('₹ 2,000 CR')).toBe(2000);
    expect(parseAmount('-50')).toBe(0);
    expect(parseAmount('')).toBe(0);
    expect(parseBankDate('27/11/2026')).toBe('2026-11-27');
    expect(parseBankDate('27-11-26')).toBe('2026-11-27');
    expect(parseBankDate('27 Nov 2026')).toBe('2026-11-27');
    expect(parseBankDate('27-Nov-2026')).toBe('2026-11-27');
    expect(parseBankDate('2026-11-27 10:15')).toBe('2026-11-27');
    expect(parseBankDate('junk')).toBeNull();
  });

  it('finds the header below account details and keeps only credits', () => {
    const grid = [
      ['Account statement', ''],
      ['Account no', 'XXXX1234'],
      ['Txn Date', 'Narration', 'Chq./Ref.No.', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'],
      ['27/11/26', 'UPI-RAVI K-ravi@okaxis-UTIB0001-633112345678-P7K2M9', '0000633112345678', '', '1,500.00', '10,000'],
      ['27/11/26', 'ATM WDL', '', '2,000.00', '', '8,000'],
      ['Total', '', '', '2,000.00', '1,500.00', ''],
    ];
    const { rows } = readStatement(grid);
    expect(rows).toHaveLength(1); // the totals line has no date and is skipped
    expect(rows[0]).toMatchObject({ line: 4, date: '2026-11-27', credit: 1500 });
  });

  it('reads Dr/Cr layouts', () => {
    const grid = [
      ['Date', 'Description', 'Amount', 'Dr/Cr'],
      ['2026-11-27', 'UPI/CR/633112345678/RAVI', '900', 'CR'],
      ['2026-11-27', 'POS', '100', 'DR'],
    ];
    expect(readStatement(grid).rows).toEqual([{ line: 2, date: '2026-11-27', narration: 'UPI/CR/633112345678/RAVI', credit: 900, ref: '' }]);
  });

  it('explains an unknown layout', () => {
    expect(() => readStatement([['a', 'b'], ['1', '2']])).toThrow(/Date, Narration/);
  });

  it('finds 12-digit UPI references only', () => {
    expect(upiRefs('UPI/633112345678/x 1234567890123')).toEqual(['633112345678']);
  });

  it('matches by short code, then customer UTR, then a unique amount', () => {
    const day = new Date('2026-11-27T04:00:00Z');
    const exp = new Date('2026-11-27T18:29:00Z');
    const intents = [
      { id: 1, refCode: 'P7K2M9', amount: 1500, customerUtr: null, createdAt: day, expiresAt: exp },
      { id: 2, refCode: 'PAAAAA', amount: 900, customerUtr: '633100000002', createdAt: day, expiresAt: exp },
      { id: 3, refCode: 'PBBBBB', amount: 750, customerUtr: null, createdAt: day, expiresAt: exp },
      { id: 4, refCode: 'PCCCCC', amount: 400, customerUtr: null, createdAt: day, expiresAt: exp },
      { id: 5, refCode: 'PDDDDD', amount: 400, customerUtr: null, createdAt: day, expiresAt: exp },
    ];
    const rows = [
      { line: 1, date: '2026-11-27', narration: 'UPI-RAVI-633112345678-P7K2M9', credit: 1500, ref: '' },
      { line: 2, date: '2026-11-27', narration: 'UPI/CR/633100000002/MEENA', credit: 900, ref: '' },
      { line: 3, date: '2026-11-27', narration: 'UPI/CR/633100000003/KUMAR', credit: 750, ref: '' },
      { line: 4, date: '2026-11-27', narration: 'UPI/CR/633100000004/X', credit: 400, ref: '' }, // two requests of 400: not guessed
      { line: 5, date: '2026-11-26', narration: 'UPI/CR/633100000005/OLD', credit: 750, ref: '' }, // before the request
      { line: 6, date: '2026-11-27', narration: 'UPI/CR/633199999999/USED', credit: 1500, ref: '' },
    ];
    const { matches, unmatched } = matchStatement(rows, intents, new Set(['633199999999']));
    expect(matches.map((m) => [m.row.line, m.intentId, m.how, m.sure, m.utr])).toEqual([
      [1, 1, 'ref_code', true, '633112345678'],
      [2, 2, 'customer_utr', true, '633100000002'],
      [3, 3, 'amount', false, '633100000003'],
    ]);
    expect(unmatched.map((r) => r.line)).toEqual([4, 5]);
  });

  it('a short code with a different amount is not a match', () => {
    const d = new Date('2026-11-27T04:00:00Z');
    const r = matchStatement(
      [{ line: 1, date: '2026-11-27', narration: 'UPI P7K2M9', credit: 100, ref: '' }],
      [{ id: 1, refCode: 'P7K2M9', amount: 1500, customerUtr: null, createdAt: d, expiresAt: d }]
    );
    expect(r.matches).toHaveLength(0);
  });
});

describe('customer email', () => {
  it('checks addresses', () => {
    expect(isValidEmail('ravi@example.in')).toBe(true);
    expect(isValidEmail('ravi@example')).toBe(false);
    expect(isValidEmail('a b@example.in')).toBe(false);
    expect(isValidEmail('')).toBe(false);
  });

  it('escapes text and links URLs in HTML', () => {
    const html = textToHtml('Pay <now>: https://x.example.in/p\n\nThanks');
    expect(html).toContain('&lt;now&gt;');
    expect(html).toContain('<a href="https://x.example.in/p">');
    expect(html).not.toContain('<now>');
  });

  it('has subjects in every language for each customer message', () => {
    for (const t of DEFAULT_TEMPLATES) {
      if (t.key === 'portal_otp' || t.key === 'vault_release_ok') {
        expect(EMAIL_SUBJECTS[t.key]).toBeUndefined();
        continue;
      }
      for (const l of ['en', 'ta', 'ml', 'kn', 'te', 'hi'] as const) expect(EMAIL_SUBJECTS[t.key]?.[l]).toBeTruthy();
    }
    expect(emailSubjectFor('loan_created', 'hi', { receipt_no: '10431' })).toBe('आपकी गिरवी पर्ची 10431');
    expect(emailSubjectFor('loan_created', 'xx', { receipt_no: '1' })).toBe('Your pawn ticket 1');
    expect(emailSubjectFor('portal_otp', 'en', {})).toBeNull();
  });

  it('reminder with portal link has the link parameter in every language', () => {
    const t = DEFAULT_TEMPLATES.find((x) => x.key === 'interest_due_link')!;
    expect(t.paramOrder).toContain('portal_link');
    for (const body of [t.bodyEn, t.bodyTa, ...Object.values(t.bodies ?? {})]) expect(body).toContain('{portal_link}');
  });
});

describe('pawn ticket copy', () => {
  it('hides most of the mobile number', () => {
    expect(maskMobile('98765 43210')).toBe('XXXXXX3210');
    expect(maskMobile('')).toBe('');
  });
});
