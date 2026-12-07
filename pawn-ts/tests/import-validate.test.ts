import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { normalizeHeader, parseImportFile } from '../src/modules/imports/import-parse.js';
import {
  missingColumns,
  parseImportDate,
  parseImportNumber,
  templateCsv,
  validateCustomers,
  validateLoans,
  validatePartPayments,
  type ImportContext,
} from '../src/modules/imports/import-validate.js';

function ctx(over: Partial<ImportContext> = {}): ImportContext {
  return {
    today: '2026-11-27',
    customerMobileName: new Set(['9800000001|lakshmi r']),
    customerLegacyRefs: new Set(['c-1']),
    customerNumbers: new Set([1, 2]),
    customerByRef: new Map([
      ['c-1', 10],
      ['2', 11],
    ]),
    existingReceipts: new Set([100]),
    masters: [
      { commodity: 'gold', subCategoryId: 3, subCategoryName: 'Necklace', itemId: 7, itemName: 'Chain' },
      { commodity: 'silver', subCategoryId: 4, subCategoryName: 'Anklet', itemId: 8, itemName: 'Kolusu' },
    ],
    purities: [
      { id: 1, name: 'KDM 916' },
      { id: 2, name: 'Ordinary' },
      { id: 3, name: 'Hallmark' },
      { id: 4, name: 'N/A' },
    ],
    loansByReceipt: new Map([[100, { id: 50, customerId: 10, loanDate: '2026-05-01', loanAmount: 40000, isSettled: 0 }]]),
    ...over,
  };
}

describe('import field parsing', () => {
  it('dates in the common Indian formats', () => {
    expect(parseImportDate('2026-04-05')).toBe('2026-04-05');
    expect(parseImportDate('05-04-2026')).toBe('2026-04-05');
    expect(parseImportDate('5/4/2026')).toBe('2026-04-05');
    expect(parseImportDate('31-02-2026')).toBeNull();
    expect(parseImportDate('April 5')).toBeNull();
    expect(parseImportDate('')).toBeNull();
  });
  it('amounts with rupee sign and Indian commas', () => {
    expect(parseImportNumber('₹ 1,20,000.50')).toBe(120000.5);
    expect(parseImportNumber('Rs.500')).toBe(500);
    expect(parseImportNumber('')).toBeNull();
    expect(parseImportNumber('12a')).toBeNaN();
  });
  it('headers are normalized', () => {
    expect(normalizeHeader('﻿ Loan Date ')).toBe('loan_date');
    expect(normalizeHeader('Gross-Weight (g)')).toBe('gross_weight_g');
  });
});

describe('customers', () => {
  it('dedupes on mobile + name against the shop and within the file', () => {
    const out = validateCustomers(
      [
        { name: 'Lakshmi R', mobile_no: '+91 98000 00001' },
        { name: 'Ravi', mobile_no: '9800000002' },
        { name: 'ravi', mobile_no: '9800000002' },
        { name: 'Arun', legacy_ref: 'C-1' },
        { name: '', aadhaar_no: '1234' },
      ],
      ctx()
    );
    expect(out.results.map((r) => r.errors.length > 0)).toEqual([true, false, true, true, true]);
    expect(out.records.size).toBe(1);
    expect(out.results[4].errors).toEqual(['name is required', 'aadhaar_no must be 12 digits']);
  });
  it('customer_no must be new', () => {
    const out = validateCustomers([{ name: 'A', customer_no: '2' }, { name: 'B', customer_no: '9' }], ctx());
    expect(out.results[0].errors[0]).toMatch(/already exists/);
    expect(out.records.get(3)?.customerNo).toBe(9);
  });
});

describe('loans', () => {
  const base = {
    receipt_no: '501',
    loan_date: '12-04-2026',
    customer_ref: 'C-1',
    commodity: 'Gold',
    loan_amount: '45,000',
    item_category: 'necklace',
    item_name: 'CHAIN',
    purity: 'KDM 916',
    gross_weight: '12.4',
    stone_weight: '0.2',
  };
  it('groups item rows by receipt and computes net weight', () => {
    const out = validateLoans([base, { receipt_no: '501', item_category: 'Necklace', item_name: 'Chain', gross_weight: '5' }], ctx());
    expect(out.results.every((r) => r.errors.length === 0)).toBe(true);
    const loan = out.records.get(2)!;
    expect(loan.receiptNo).toBe(501);
    expect(loan.customerRowId).toBe(10);
    expect(loan.loanDate).toBe('2026-04-12');
    expect(loan.items.map((i) => i.netWeight)).toEqual([12.2, 5]);
    expect(loan.items[1].purityId).toBe(1);
  });
  it('one bad item row fails the whole receipt', () => {
    const out = validateLoans([base, { receipt_no: '501', item_category: 'Necklace', item_name: 'Chain', gross_weight: '0' }], ctx());
    expect(out.records.size).toBe(0);
    expect(out.results[0].errors).toEqual(['another row of receipt 501 has errors']);
    expect(out.results[1].errors[0]).toMatch(/net weight/);
  });
  it('rejects duplicates, future dates, unknown masters and customers', () => {
    const out = validateLoans(
      [
        { ...base, receipt_no: '100' },
        { ...base, receipt_no: '502', loan_date: '2027-01-01' },
        { ...base, receipt_no: '503', item_name: 'Bangle' },
        { ...base, receipt_no: '504', customer_ref: 'nobody' },
        { ...base, receipt_no: 'A505' },
        { ...base, receipt_no: '506' },
        { ...base, receipt_no: '506', loan_amount: '1' },
      ],
      ctx()
    );
    const errs = out.results.map((r) => r.errors.join(' | '));
    expect(errs[0]).toMatch(/already exists/);
    expect(errs[1]).toMatch(/future/);
    expect(errs[2]).toMatch(/not in the gold item masters/);
    expect(errs[3]).toMatch(/does not match any customer/);
    expect(errs[4]).toMatch(/whole number/);
    expect(errs[6]).toMatch(/loan_amount differs/);
    expect(out.records.size).toBe(0);
  });
  it('repeated header values may differ only in case', () => {
    const out = validateLoans([{ ...base, receipt_no: '777' }, { ...base, receipt_no: '777', commodity: 'gold' }], ctx());
    expect(out.results.every((r) => r.errors.length === 0)).toBe(true);
    expect(out.records.get(2)?.items).toHaveLength(2);
  });
  it('closed loans need a closing date; silver uses purity 4', () => {
    const out = validateLoans(
      [
        { ...base, status: 'closed' },
        { ...base, receipt_no: '600', commodity: 'silver', item_category: 'Anklet', item_name: 'Kolusu', purity: '' },
      ],
      ctx()
    );
    expect(out.results[0].errors).toContain('closed_date is required for closed loans');
    expect(out.records.get(3)?.items[0].purityId).toBe(4);
  });
});

describe('part payments', () => {
  it('matches loans and splits principal / interest', () => {
    const out = validatePartPayments(
      [
        { receipt_no: '100', pay_date: '2026-06-01', amount: '5000', interest_part: '1000' },
        { receipt_no: '100', pay_date: '2026-04-01', amount: '5000' },
        { receipt_no: '999', pay_date: '2026-06-01', amount: '5000' },
        { receipt_no: '100', pay_date: '2026-06-01', amount: '5000', principal_part: '3000', interest_part: '1000' },
      ],
      ctx()
    );
    expect(out.records.get(2)).toMatchObject({ loanId: 50, principalPart: 4000, interestPart: 1000 });
    expect(out.results[1].errors[0]).toMatch(/before the loan date/);
    expect(out.results[2].errors[0]).toMatch(/import loans first/);
    expect(out.results[3].errors[0]).toMatch(/must equal amount/);
  });
});

describe('files', () => {
  it('reads the CSV template back', async () => {
    const rows = await parseImportFile(Buffer.from(templateCsv('loans')), 'loans.csv');
    expect(rows).toHaveLength(2);
    expect(rows[0].receipt_no).toBe('501');
    expect(missingColumns('loans', rows)).toEqual([]);
    expect(missingColumns('loans', [{ receipt_no: '1' }])).toContain('loan_date');
  });
  it('reads xlsx with real date cells', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Loans');
    ws.addRow(['Receipt No', 'Loan Date', 'Loan Amount']);
    ws.addRow([501, new Date(Date.UTC(2026, 3, 12)), 45000]);
    ws.addRow([]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const rows = await parseImportFile(buf, 'x.XLSX');
    expect(rows).toEqual([{ receipt_no: '501', loan_date: '2026-04-12', loan_amount: '45000' }]);
  });
  it('rejects other file types', async () => {
    await expect(parseImportFile(Buffer.from('x'), 'a.pdf')).rejects.toThrow(/csv or .xlsx/);
  });
});
