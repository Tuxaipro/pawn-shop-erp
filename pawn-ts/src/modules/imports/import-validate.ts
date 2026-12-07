import type { RawRow } from './import-parse.js';

/**
 * Pure validation for data import. The service builds the lookup context from the database;
 * these functions only look at the rows and that context, so they are unit-testable.
 */

export const IMPORT_ENTITIES = ['customers', 'loans', 'part_payments', 'bank_deposits'] as const;
export type ImportEntity = (typeof IMPORT_ENTITIES)[number];

export const TEMPLATES: Record<ImportEntity, { columns: string[]; required: string[]; example: string[][] }> = {
  customers: {
    columns: [
      'legacy_ref', 'customer_no', 'name', 'father_husband_name', 'address1', 'address2', 'city', 'state',
      'pin_code', 'mobile_no', 'whatsapp_no', 'aadhaar_no', 'pan_no', 'occupation', 'nominee_name', 'nominee_relation',
    ],
    required: ['name'],
    example: [
      ['C-1001', '', 'Lakshmi R', 'Raman', '12 North Street', '', 'Madurai', 'Tamil Nadu', '625001', '9800000001', '', '', '', 'Tailor', '', ''],
    ],
  },
  loans: {
    columns: [
      'receipt_no', 'loan_date', 'customer_ref', 'commodity', 'loan_amount', 'interest_rate', 'loan_condition',
      'months', 'status', 'closed_date', 'settled_amount', 'item_category', 'item_name', 'purity', 'no_of_items',
      'gross_weight', 'stone_weight', 'wastage_weight',
    ],
    required: ['receipt_no', 'loan_date', 'customer_ref', 'commodity', 'loan_amount', 'item_category', 'item_name', 'gross_weight'],
    example: [
      ['501', '2026-04-12', 'C-1001', 'gold', '45000', '1.5', 'general', '', 'open', '', '', 'Necklace', 'Chain', 'KDM 916', '1', '12.400', '0.200', '0'],
      ['501', '', '', '', '', '', '', '', '', '', '', 'Ring', 'Ring', 'KDM 916', '2', '6.100', '0', '0'],
    ],
  },
  part_payments: {
    columns: ['receipt_no', 'pay_date', 'amount', 'principal_part', 'interest_part'],
    required: ['receipt_no', 'pay_date', 'amount'],
    example: [['501', '2026-07-01', '5000', '4000', '1000']],
  },
  bank_deposits: {
    columns: ['receipt_no', 'bank_name', 'bank_receipt_no', 'deposit_amount', 'deposit_date', 'closing_date', 'settled'],
    required: ['receipt_no', 'bank_name', 'deposit_amount'],
    example: [['501', 'Indian Bank', 'IB-7781', '40000', '2026-04-15', '', 'no']],
  },
};

export function templateCsv(entity: ImportEntity): string {
  const t = TEMPLATES[entity];
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [t.columns, ...t.example].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}

// ─── field parsers ─────────────────────────────────────────────────────────

/** YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY → YYYY-MM-DD, or null. */
export function parseImportDate(s: string | undefined): string | null {
  const v = (s ?? '').trim();
  if (!v) return null;
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(v);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v);
    if (!match) return null;
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "1,20,000.50" / "₹ 5000" → number; '' → null; junk → NaN. */
export function parseImportNumber(s: string | undefined): number | null {
  const v = (s ?? '').replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  if (!v) return null;
  return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
}

function yes(s: string | undefined) {
  return /^(y|yes|true|1|closed|settled)$/i.test((s ?? '').trim());
}

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const digits = (s: string) => s.replace(/\D/g, '');

// ─── context and results ───────────────────────────────────────────────────

export interface MasterItem {
  commodity: 'gold' | 'silver';
  subCategoryId: number;
  subCategoryName: string;
  itemId: number;
  itemName: string;
}

export interface ImportContext {
  today: string; // YYYY-MM-DD (India)
  /** customers: existing "mobile|name" keys, legacy refs and customer numbers */
  customerMobileName: Set<string>;
  customerLegacyRefs: Set<string>;
  customerNumbers: Set<number>;
  /** loans: map a customer_ref (legacy ref, lowercased, or customer number) to the customer row id */
  customerByRef: Map<string, number>;
  existingReceipts: Set<number>;
  masters: MasterItem[];
  purities: { id: number; name: string }[];
  /** part payments / bank deposits: open-or-closed loans in this branch by receipt number */
  loansByReceipt: Map<number, { id: number; customerId: number; loanDate: string; loanAmount: number; isSettled: number }>;
}

export interface RowResult {
  rowNo: number;
  errors: string[];
  /** rows that make up one record share a group key (loans: the receipt number) */
  group: string;
}

export interface ValidCustomer {
  legacyRef: string;
  customerNo: number | null;
  name: string;
  fatherHusbandName: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  pinCode: string;
  mobileNo: string;
  whatsappNo: string;
  aadhaarNo: string;
  panNo: string;
  occupation: string;
  nomineeName: string;
  nomineeRelation: string;
}

export interface ValidLoanItem {
  subCategoryId: number;
  itemId: number;
  purityId: number;
  noOfItems: number;
  grossWeight: number;
  stoneWeight: number;
  wastageWeight: number;
  netWeight: number;
}

export interface ValidLoan {
  receiptNo: number;
  loanDate: string;
  customerRowId: number;
  commodity: 'gold' | 'silver';
  loanAmount: number;
  interestRate: number | null;
  loanCondition: 'general' | 'personal';
  months: number | null;
  closed: boolean;
  closedDate: string | null;
  settledAmount: number;
  items: ValidLoanItem[];
  rowNos: number[];
}

export interface ValidPartPayment {
  loanId: number;
  payDate: string;
  amount: number;
  principalPart: number;
  interestPart: number;
}

export interface ValidBankDeposit {
  loanId: number;
  customerId: number;
  bankName: string;
  receiptNo: string;
  depositAmount: number;
  depositDate: string | null;
  closingDate: string | null;
  settled: boolean;
}

export interface ValidationOutput<T> {
  results: RowResult[];
  /** valid records keyed by first row number */
  records: Map<number, T>;
}

function missingRequired(row: RawRow, required: string[]) {
  return required.filter((c) => !(row[c] ?? '').trim()).map((c) => `${c} is required`);
}

/** Check the file has the template's required columns. Returns the missing ones. */
export function missingColumns(entity: ImportEntity, rows: RawRow[]): string[] {
  if (rows.length === 0) return [];
  const present = new Set(rows.flatMap((r) => Object.keys(r)));
  return TEMPLATES[entity].required.filter((c) => !present.has(c));
}

// ─── customers ─────────────────────────────────────────────────────────────

export function validateCustomers(rows: RawRow[], ctx: ImportContext): ValidationOutput<ValidCustomer> {
  const results: RowResult[] = [];
  const records = new Map<number, ValidCustomer>();
  const seenMobileName = new Set<string>();
  const seenRefs = new Set<string>();
  const seenNumbers = new Set<number>();

  rows.forEach((row, i) => {
    const rowNo = i + 2; // header is row 1
    const errors = missingRequired(row, TEMPLATES.customers.required);
    const name = (row.name ?? '').trim();
    const mobile = digits(row.mobile_no ?? '').slice(-10);
    const legacyRef = (row.legacy_ref ?? '').trim();
    const aadhaar = digits(row.aadhaar_no ?? '');
    const pan = (row.pan_no ?? '').trim().toUpperCase();
    const customerNoRaw = parseImportNumber(row.customer_no);

    if (name.length > 200) errors.push('name is longer than 200 characters');
    if (row.mobile_no?.trim() && mobile.length !== 10) errors.push('mobile_no must have 10 digits');
    if (aadhaar && aadhaar.length !== 12) errors.push('aadhaar_no must be 12 digits');
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) errors.push('pan_no is not a valid PAN');
    if (legacyRef.length > 60) errors.push('legacy_ref is longer than 60 characters');

    let customerNo: number | null = null;
    if (customerNoRaw !== null) {
      if (!Number.isInteger(customerNoRaw) || customerNoRaw <= 0) errors.push('customer_no must be a whole number');
      else if (ctx.customerNumbers.has(customerNoRaw)) errors.push(`customer_no ${customerNoRaw} already exists`);
      else if (seenNumbers.has(customerNoRaw)) errors.push(`customer_no ${customerNoRaw} appears twice in the file`);
      else customerNo = customerNoRaw;
    }
    if (legacyRef) {
      const k = legacyRef.toLowerCase();
      if (ctx.customerLegacyRefs.has(k)) errors.push(`legacy_ref ${legacyRef} was already imported`);
      else if (seenRefs.has(k)) errors.push(`legacy_ref ${legacyRef} appears twice in the file`);
    }
    if (mobile && name) {
      const k = `${mobile}|${key(name)}`;
      if (ctx.customerMobileName.has(k)) errors.push('a customer with this mobile and name already exists');
      else if (seenMobileName.has(k)) errors.push('same mobile and name appears twice in the file');
    }

    results.push({ rowNo, errors, group: String(rowNo) });
    if (errors.length === 0) {
      if (legacyRef) seenRefs.add(legacyRef.toLowerCase());
      if (mobile && name) seenMobileName.add(`${mobile}|${key(name)}`);
      if (customerNo) seenNumbers.add(customerNo);
      records.set(rowNo, {
        legacyRef,
        customerNo,
        name,
        fatherHusbandName: (row.father_husband_name ?? '').trim().slice(0, 200),
        address1: (row.address1 ?? '').trim().slice(0, 250),
        address2: (row.address2 ?? '').trim().slice(0, 250),
        city: (row.city ?? '').trim().slice(0, 100),
        state: (row.state ?? '').trim().slice(0, 60),
        pinCode: digits(row.pin_code ?? '').slice(0, 10),
        mobileNo: mobile,
        whatsappNo: digits(row.whatsapp_no ?? '').slice(-10),
        aadhaarNo: aadhaar,
        panNo: pan,
        occupation: (row.occupation ?? '').trim().slice(0, 200),
        nomineeName: (row.nominee_name ?? '').trim().slice(0, 200),
        nomineeRelation: (row.nominee_relation ?? '').trim().slice(0, 100),
      });
    }
  });
  return { results, records };
}

// ─── loans (one row per item; rows with the same receipt_no form one loan) ─

const LOAN_HEADER_FIELDS = ['loan_date', 'customer_ref', 'commodity', 'loan_amount', 'interest_rate', 'loan_condition', 'months', 'status', 'closed_date', 'settled_amount'];

function findPurity(ctx: ImportContext, raw: string, commodity: 'gold' | 'silver'): number | null {
  if (commodity === 'silver') return 4;
  const v = raw.trim();
  if (!v) return 1;
  const n = Number(v);
  if (Number.isInteger(n) && [1, 2, 3].includes(n)) return n;
  const p = ctx.purities.find((x) => key(x.name) === key(v) && x.id !== 4);
  return p?.id ?? null;
}

export function validateLoans(rows: RawRow[], ctx: ImportContext): ValidationOutput<ValidLoan> {
  // group rows by receipt number, keeping file order
  const groups = new Map<string, { rowNo: number; row: RawRow }[]>();
  rows.forEach((row, i) => {
    const g = (row.receipt_no ?? '').trim() || `#row${i + 2}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push({ rowNo: i + 2, row });
  });

  const results: RowResult[] = [];
  const records = new Map<number, ValidLoan>();

  for (const [group, members] of groups) {
    const head = members[0].row;
    const headErrors: string[] = [];
    const receipt = parseImportNumber(head.receipt_no);
    if (receipt === null) headErrors.push('receipt_no is required');
    else if (!Number.isInteger(receipt) || receipt <= 0) headErrors.push('receipt_no must be a whole number (no letters)');
    else if (ctx.existingReceipts.has(receipt)) headErrors.push(`receipt_no ${receipt} already exists in this branch`);

    for (const c of ['loan_date', 'customer_ref', 'commodity', 'loan_amount']) {
      if (!(head[c] ?? '').trim()) headErrors.push(`${c} is required on the first row of the receipt`);
    }
    const loanDate = parseImportDate(head.loan_date);
    if (head.loan_date?.trim() && !loanDate) headErrors.push('loan_date is not a valid date (use YYYY-MM-DD or DD-MM-YYYY)');
    if (loanDate && loanDate > ctx.today) headErrors.push('loan_date is in the future');

    const commodityRaw = key(head.commodity ?? '');
    const commodity = commodityRaw === 'gold' || commodityRaw === 'g' ? 'gold' : commodityRaw === 'silver' || commodityRaw === 's' ? 'silver' : null;
    if (head.commodity?.trim() && !commodity) headErrors.push('commodity must be gold or silver');

    const ref = (head.customer_ref ?? '').trim();
    const customerRowId = ref ? (ctx.customerByRef.get(ref.toLowerCase()) ?? null) : null;
    if (ref && customerRowId === null) headErrors.push(`customer_ref ${ref} does not match any customer (import customers first)`);

    const loanAmount = parseImportNumber(head.loan_amount);
    if (loanAmount !== null && (!Number.isFinite(loanAmount) || loanAmount <= 0)) headErrors.push('loan_amount must be more than 0');

    const rate = parseImportNumber(head.interest_rate);
    if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 10)) headErrors.push('interest_rate must be per month, between 0 and 10');

    const condRaw = key(head.loan_condition ?? '');
    const loanCondition = condRaw === 'personal' ? 'personal' : condRaw === '' || condRaw === 'general' ? 'general' : null;
    if (!loanCondition) headErrors.push('loan_condition must be general or personal');
    const months = parseImportNumber(head.months);
    if (loanCondition === 'personal' && (months === null || !Number.isInteger(months) || months <= 0)) {
      headErrors.push('months is required for personal loans');
    }

    const statusRaw = key(head.status ?? '');
    const closed = ['closed', 'settled', 'redeemed'].includes(statusRaw);
    if (statusRaw && !closed && statusRaw !== 'open') headErrors.push('status must be open or closed');
    const closedDate = parseImportDate(head.closed_date);
    if (closed && !closedDate) headErrors.push('closed_date is required for closed loans');
    if (closedDate && loanDate && closedDate < loanDate) headErrors.push('closed_date is before loan_date');
    if (closedDate && closedDate > ctx.today) headErrors.push('closed_date is in the future');
    const settled = parseImportNumber(head.settled_amount);
    if (settled !== null && (!Number.isFinite(settled) || settled < 0)) headErrors.push('settled_amount is not a valid amount');

    const items: ValidLoanItem[] = [];
    const rowErrors = new Map<number, string[]>();
    for (const [idx, { rowNo, row }] of members.entries()) {
      const errs: string[] = [];
      if (idx > 0) {
        for (const f of LOAN_HEADER_FIELDS) {
          const v = (row[f] ?? '').trim();
          if (v && key(v) !== key(head[f] ?? '')) errs.push(`${f} differs from the first row of receipt ${group}`);
        }
      }
      for (const c of ['item_category', 'item_name', 'gross_weight']) {
        if (!(row[c] ?? '').trim()) errs.push(`${c} is required`);
      }
      const gross = parseImportNumber(row.gross_weight) ?? 0;
      const stone = parseImportNumber(row.stone_weight) ?? 0;
      const wastage = parseImportNumber(row.wastage_weight) ?? 0;
      const count = parseImportNumber(row.no_of_items) ?? 1;
      if (![gross, stone, wastage].every(Number.isFinite) || stone < 0 || wastage < 0) errs.push('weights must be numbers');
      const net = Math.round((gross - stone - wastage) * 1000) / 1000;
      if (Number.isFinite(net) && net <= 0) errs.push('net weight (gross − stone − wastage) must be more than 0');
      if (!Number.isInteger(count) || count <= 0) errs.push('no_of_items must be a whole number');

      let master: MasterItem | undefined;
      if (commodity && row.item_category?.trim() && row.item_name?.trim()) {
        master = ctx.masters.find(
          (m) => m.commodity === commodity && key(m.subCategoryName) === key(row.item_category) && key(m.itemName) === key(row.item_name)
        );
        if (!master) errs.push(`item ${row.item_category} / ${row.item_name} is not in the ${commodity} item masters`);
      }
      const purityId = commodity ? findPurity(ctx, row.purity ?? '', commodity) : null;
      if (commodity && purityId === null) errs.push(`purity ${row.purity} is not known`);

      rowErrors.set(rowNo, errs);
      if (errs.length === 0 && master && purityId) {
        items.push({
          subCategoryId: master.subCategoryId,
          itemId: master.itemId,
          purityId,
          noOfItems: count,
          grossWeight: gross,
          stoneWeight: stone,
          wastageWeight: wastage,
          netWeight: net,
        });
      }
    }

    const anyRowError = [...rowErrors.values()].some((e) => e.length > 0);
    members.forEach(({ rowNo }, idx) => {
      const own = [...(idx === 0 ? headErrors : []), ...(rowErrors.get(rowNo) ?? [])];
      if (own.length === 0 && (headErrors.length > 0 || anyRowError)) own.push(`another row of receipt ${group} has errors`);
      results.push({ rowNo, errors: own, group });
    });

    if (headErrors.length === 0 && !anyRowError) {
      ctx.existingReceipts.add(receipt!); // later groups in this file can't reuse it
      records.set(members[0].rowNo, {
        receiptNo: receipt!,
        loanDate: loanDate!,
        customerRowId: customerRowId!,
        commodity: commodity!,
        loanAmount: loanAmount!,
        interestRate: rate,
        loanCondition: loanCondition!,
        months: loanCondition === 'personal' ? months : null,
        closed,
        closedDate: closed ? closedDate : null,
        settledAmount: settled ?? 0,
        items,
        rowNos: members.map((m) => m.rowNo),
      });
    }
  }
  results.sort((a, b) => a.rowNo - b.rowNo);
  return { results, records };
}

// ─── part payments and bank deposits (need the loans loaded first) ─────────

function loanFor(ctx: ImportContext, raw: string | undefined, errors: string[]) {
  const receipt = parseImportNumber(raw);
  if (receipt === null) return null;
  if (!Number.isInteger(receipt)) {
    errors.push('receipt_no must be a whole number');
    return null;
  }
  const loan = ctx.loansByReceipt.get(receipt);
  if (!loan) errors.push(`receipt_no ${receipt} is not a loan in this branch (import loans first)`);
  return loan ?? null;
}

export function validatePartPayments(rows: RawRow[], ctx: ImportContext): ValidationOutput<ValidPartPayment> {
  const results: RowResult[] = [];
  const records = new Map<number, ValidPartPayment>();
  rows.forEach((row, i) => {
    const rowNo = i + 2;
    const errors = missingRequired(row, TEMPLATES.part_payments.required);
    const loan = loanFor(ctx, row.receipt_no, errors);
    const payDate = parseImportDate(row.pay_date);
    if (row.pay_date?.trim() && !payDate) errors.push('pay_date is not a valid date');
    if (payDate && payDate > ctx.today) errors.push('pay_date is in the future');
    if (payDate && loan && payDate < loan.loanDate) errors.push('pay_date is before the loan date');
    const amount = parseImportNumber(row.amount);
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) errors.push('amount must be more than 0');
    let principal = parseImportNumber(row.principal_part);
    let interest = parseImportNumber(row.interest_part);
    if ((principal !== null && !Number.isFinite(principal)) || (interest !== null && !Number.isFinite(interest))) {
      errors.push('principal_part and interest_part must be numbers');
    }
    if (amount && Number.isFinite(amount)) {
      if (principal === null && interest === null) principal = amount;
      if (principal === null) principal = amount - (interest ?? 0);
      if (interest === null) interest = amount - principal;
      if (Math.abs(principal + interest - amount) > 0.01) errors.push('principal_part + interest_part must equal amount');
      if (principal < 0 || interest < 0) errors.push('principal_part and interest_part cannot be negative');
    }
    results.push({ rowNo, errors, group: String(rowNo) });
    if (errors.length === 0 && loan) {
      records.set(rowNo, { loanId: loan.id, payDate: payDate!, amount: amount!, principalPart: principal!, interestPart: interest! });
    }
  });
  return { results, records };
}

export function validateBankDeposits(rows: RawRow[], ctx: ImportContext): ValidationOutput<ValidBankDeposit> {
  const results: RowResult[] = [];
  const records = new Map<number, ValidBankDeposit>();
  rows.forEach((row, i) => {
    const rowNo = i + 2;
    const errors = missingRequired(row, TEMPLATES.bank_deposits.required);
    const loan = loanFor(ctx, row.receipt_no, errors);
    const amount = parseImportNumber(row.deposit_amount);
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) errors.push('deposit_amount must be more than 0');
    const depositDate = parseImportDate(row.deposit_date);
    if (row.deposit_date?.trim() && !depositDate) errors.push('deposit_date is not a valid date');
    if (depositDate && depositDate > ctx.today) errors.push('deposit_date is in the future');
    const closingDate = parseImportDate(row.closing_date);
    if (row.closing_date?.trim() && !closingDate) errors.push('closing_date is not a valid date');
    if (closingDate && depositDate && closingDate < depositDate) errors.push('closing_date is before deposit_date');
    const bankName = (row.bank_name ?? '').trim();
    if (bankName.length > 200) errors.push('bank_name is longer than 200 characters');
    results.push({ rowNo, errors, group: String(rowNo) });
    if (errors.length === 0 && loan) {
      records.set(rowNo, {
        loanId: loan.id,
        customerId: loan.customerId,
        bankName,
        receiptNo: (row.bank_receipt_no ?? '').trim().slice(0, 200),
        depositAmount: amount!,
        depositDate,
        closingDate,
        settled: yes(row.settled) || !!closingDate,
      });
    }
  });
  return { results, records };
}

export function validateRows(entity: ImportEntity, rows: RawRow[], ctx: ImportContext) {
  switch (entity) {
    case 'customers':
      return validateCustomers(rows, ctx);
    case 'loans':
      return validateLoans(rows, ctx);
    case 'part_payments':
      return validatePartPayments(rows, ctx);
    case 'bank_deposits':
      return validateBankDeposits(rows, ctx);
  }
}
