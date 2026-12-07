import { describe, expect, it } from 'vitest';
import { computeInvoice, financialYear, invoiceNumber, isValidGstin } from '../src/lib/gst.js';
import { pickName } from '../src/lib/localized-name.js';
import { diffStockCheck, packetCode, parseScan } from '../src/lib/packet-code.js';
import { licenceDaysLeft, templatesFor } from '../src/lib/registers.js';
import { buildLedgerMastersXml, buildVouchersXml, isBalanced, tidyLines, xmlEscape } from '../src/lib/tally.js';
import { DEFAULT_TEMPLATES, pickTemplateBody } from '../src/modules/notifications/templates.js';

describe('packet codes', () => {
  it('are opaque and zero-padded per branch', () => {
    expect(packetCode('main', 123)).toBe('PKT-MAIN-000123');
    expect(packetCode('Br 2/North', 7)).toBe('PKT-BR2NORTH-000007');
  });
  it('scan text: packet code, URL, old loan QR, receipt number', () => {
    expect(parseScan('pkt-main-000123')).toEqual({ code: 'PKT-MAIN-000123' });
    expect(parseScan('https://x.example/v/PKT-MAIN-000123')).toEqual({ code: 'PKT-MAIN-000123' });
    expect(parseScan('Customer: A\nID: 1\nMobile: 9\nReceipt: 10431')).toEqual({ receiptNo: 10431 });
    expect(parseScan(' 10431 ')).toEqual({ receiptNo: 10431 });
    expect(parseScan('hello')).toBeNull();
  });
  it('label holds no customer data', () => {
    expect(packetCode('MAIN', 1)).not.toMatch(/\d{10}|Customer|Mobile/);
  });
});

describe('stock check', () => {
  const expected = [
    { code: 'PKT-M-000001', receiptNo: 1, lockerNo: 'A-01' },
    { code: 'PKT-M-000002', receiptNo: 2, lockerNo: 'B-02' },
    { code: 'PKT-M-000003', receiptNo: 3, lockerNo: null },
  ];
  it('lists missing, extra and wrong-locker packets', () => {
    const d = diffStockCheck(
      expected,
      [
        { code: 'PKT-M-000001', lockerNo: 'a-01' },
        { code: 'PKT-M-000002', lockerNo: 'C-09' },
        { code: 'PKT-M-000009', lockerNo: null },
        { code: 'PKT-M-000001', lockerNo: 'A-01' },
      ],
      new Map([['PKT-M-000009', 'released']])
    );
    expect(d.found).toBe(2);
    expect(d.missing.map((m) => m.code)).toEqual(['PKT-M-000003']);
    expect(d.extra).toEqual([{ code: 'PKT-M-000009', lockerNo: null, reason: 'released' }]);
    expect(d.wrongLocker).toEqual([{ code: 'PKT-M-000002', receiptNo: 2, expected: 'B-02', found: 'C-09' }]);
  });
});

describe('GST', () => {
  it('validates GSTIN check digit', () => {
    expect(isValidGstin('33AAAAA0000A1Z5')).toBe(false);
    expect(isValidGstin('27AAPFU0939F1ZV')).toBe(true);
    expect(isValidGstin('29AAGCB7383J1Z4')).toBe(true);
    expect(isValidGstin('99AAPFU0939F1ZV')).toBe(false);
  });
  it('financial year runs April to March; invoice numbers stay within 16 characters', () => {
    expect(financialYear(new Date('2027-03-31T00:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2027-04-01T00:00:00Z'))).toBe('2027-28');
    const no = invoiceNumber('MAINBRANCH', '2026-27', 12);
    expect(no).toBe('MAINB/26-27/0012');
    expect(no.length).toBeLessThanOrEqual(16);
  });
  it('same state: CGST + SGST; other state: IGST', () => {
    const lines = [{ description: 'Service charge', hsnSac: '997113', amount: 1000, ratePercent: 18 }];
    const intra = computeInvoice(lines, '33', '33');
    expect(intra).toMatchObject({ supplyType: 'intra', taxable: 1000, cgst: 90, sgst: 90, igst: 0, total: 1180 });
    const inter = computeInvoice(lines, '33', '29');
    expect(inter).toMatchObject({ supplyType: 'inter', cgst: 0, sgst: 0, igst: 180, total: 1180 });
  });
  it('inclusive amounts and exempt lines; total rounded to the rupee', () => {
    const r = computeInvoice(
      [
        { description: 'Gold sold', hsnSac: '7113', amount: 51500, ratePercent: 3 },
        { description: 'Interest', hsnSac: '997113', amount: 333.33, ratePercent: 0, exempt: true },
      ],
      '33',
      '33',
      true
    );
    expect(r.taxable).toBe(50000);
    expect(r.cgst + r.sgst).toBe(1500);
    expect(r.exemptAmount).toBe(333.33);
    expect(r.total).toBe(51833);
    expect(r.roundOff).toBe(-0.33);
  });
});

describe('Tally XML', () => {
  it('debits are negative with ISDEEMEDPOSITIVE Yes; vouchers balance', () => {
    const lines = tidyLines([
      { ledger: 'Gold Loans to Customers', amount: 50000 },
      { ledger: 'Cash', amount: -49000 },
      { ledger: 'Interest on Gold Loans', amount: -1000 },
      { ledger: 'Cash', amount: 0 },
    ]);
    expect(isBalanced(lines)).toBe(true);
    const xml = buildVouchersXml('Kabilan & Sons', [{ date: '2026-11-27', type: 'Payment', number: 'LN-1', narration: 'New loan <1>', lines }]);
    expect(xml).toContain('<DATE>20261127</DATE>');
    expect(xml).toContain('<LEDGERNAME>Gold Loans to Customers</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-50000.00</AMOUNT>');
    expect(xml).toContain('<LEDGERNAME>Cash</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>49000.00</AMOUNT>');
    expect(xml).toContain('Kabilan &amp; Sons');
    expect(xml).toContain('New loan &lt;1&gt;');
  });
  it('ledger masters are unique', () => {
    const xml = buildLedgerMastersXml('', [
      { name: 'Cash', parent: 'Cash-in-Hand' },
      { name: 'Cash', parent: 'Cash-in-Hand' },
    ]);
    expect(xml.match(/<LEDGER /g)).toHaveLength(1);
    expect(xmlEscape(`a"b'`)).toBe('a&quot;b&apos;');
  });
});

describe('registers', () => {
  it('every state has the five registers with labels in its language', () => {
    for (const s of ['TN', 'KL', 'KA', 'AP'] as const) {
      const t = templatesFor(s);
      expect(t.map((x) => x.code)).toEqual(['pledge_register', 'pawn_ticket', 'notice_of_sale', 'account_of_sale', 'licence']);
      for (const c of t[0]!.columns) expect(c.label.local.length).toBeGreaterThan(0);
    }
    expect(templatesFor('TN')[0]!.title.local).toBe('அடகுப் பதிவேடு');
    expect(templatesFor('KL')[0]!.title.local).toBe('പണയ രജിസ്റ്റർ');
  });
  it('licence days left', () => {
    expect(licenceDaysLeft(new Date('2027-01-26T00:00:00Z'), new Date('2026-11-27T10:00:00Z'))).toBe(60);
    expect(licenceDaysLeft(null)).toBeNull();
  });
});

describe('languages', () => {
  it('picks the name in the language, falling back to English', () => {
    const row = { nameEn: 'Ring', nameTa: 'மோதிரம்', names: { hi: 'अंगूठी', ml: '' } };
    expect(pickName(row, 'ta')).toBe('மோதிரம்');
    expect(pickName(row, 'hi-IN')).toBe('अंगूठी');
    expect(pickName(row, 'ml')).toBe('Ring');
    expect(pickName(row, 'kn')).toBe('Ring');
  });
  it('every customer template has text in all six languages with the same placeholders', () => {
    for (const t of DEFAULT_TEMPLATES.filter((x) => x.key !== 'vault_release_ok')) {
      const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      for (const l of ['ml', 'kn', 'te', 'hi'] as const) {
        const body = pickTemplateBody(t, l);
        expect(body).not.toBe(t.bodyEn);
        expect(vars(body)).toEqual(vars(t.bodyEn));
      }
    }
  });
});
