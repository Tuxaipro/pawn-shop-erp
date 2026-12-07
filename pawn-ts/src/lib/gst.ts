/**
 * GST helpers (pure). Interest on pawn loans is generally exempt; charges and auction sales
 * are taxable. The rates and HSN/SAC codes a shop uses must be confirmed with its CA.
 */

/** GST state codes (first two digits of a GSTIN). */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

/** App state code → GST state code. */
export const STATE_TO_GST: Record<string, string> = { TN: '33', KL: '32', KA: '29', AP: '37', TS: '36', PY: '34' };

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Format and check digit of a GSTIN (15 characters, mod-36 checksum). */
export function isValidGstin(raw: string): boolean {
  const g = raw.trim().toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  if (!GST_STATES[g.slice(0, 2)]) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GSTIN_CHARS.indexOf(g[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  const check = GSTIN_CHARS[(36 - (sum % 36)) % 36];
  return check === g[14];
}

/** Indian financial year of a date: 1 April to 31 March, written 2026-27. */
export function financialYear(d: Date): string {
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/**
 * Invoice number: at most 16 characters (GST rule), unique per branch per financial year,
 * e.g. MAIN/26-27/0001.
 */
export function invoiceNumber(branchCode: string, fy: string, seq: number): string {
  const b = branchCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'BR';
  const short = `${fy.slice(2, 4)}-${fy.slice(5, 7)}`;
  return `${b}/${short}/${String(seq).padStart(4, '0')}`.slice(0, 16);
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface GstLineInput {
  description: string;
  hsnSac: string;
  qty?: number;
  unit?: string;
  /** Amount entered by the cashier */
  amount: number;
  ratePercent: number;
  exempt?: boolean;
  taxCodeId?: number | null;
}

export interface GstLine extends GstLineInput {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
}

/**
 * Splits tax for each line. Same state (seller = place of supply) → CGST + SGST, half each;
 * otherwise IGST. With `inclusive`, the amount entered already includes the tax.
 */
export function computeInvoice(lines: GstLineInput[], sellerState: string, placeOfSupply: string, inclusive = false) {
  const intra = sellerState === placeOfSupply;
  const out: GstLine[] = lines.map((l) => {
    const rate = l.exempt ? 0 : l.ratePercent;
    const taxable = inclusive ? r2(l.amount / (1 + rate / 100)) : r2(l.amount);
    const tax = r2((taxable * rate) / 100);
    const half = r2(tax / 2);
    return {
      ...l,
      taxable,
      cgst: intra ? half : 0,
      sgst: intra ? r2(tax - half) : 0,
      igst: intra ? 0 : tax,
    };
  });
  const sum = (k: 'taxable' | 'cgst' | 'sgst' | 'igst', f: (l: GstLine) => boolean = () => true) =>
    r2(out.filter(f).reduce((s, l) => s + l[k], 0));
  const taxable = sum('taxable', (l) => !l.exempt);
  const exemptAmount = sum('taxable', (l) => !!l.exempt);
  const cgst = sum('cgst');
  const sgst = sum('sgst');
  const igst = sum('igst');
  const gross = r2(taxable + exemptAmount + cgst + sgst + igst);
  const total = Math.round(gross);
  return {
    supplyType: intra ? ('intra' as const) : ('inter' as const),
    lines: out,
    taxable,
    exemptAmount,
    cgst,
    sgst,
    igst,
    roundOff: r2(total - gross),
    total,
  };
}

/** Default tax codes for a new shop. Every rate must be confirmed with the shop's CA. */
export const DEFAULT_TAX_CODES = [
  { code: 'AUCTION_GOLD', name: 'Gold ornaments sold at auction', hsnSac: '7113', ratePercent: 3, exempt: false, kind: 'goods' },
  { code: 'AUCTION_SILVER', name: 'Silver articles sold at auction', hsnSac: '7113', ratePercent: 3, exempt: false, kind: 'goods' },
  { code: 'SERVICE_CHARGE', name: 'Service / processing charges', hsnSac: '997113', ratePercent: 18, exempt: false, kind: 'service' },
  { code: 'NOTICE_CHARGE', name: 'Notice and documentation charges', hsnSac: '997113', ratePercent: 18, exempt: false, kind: 'service' },
  { code: 'LOAN_INTEREST', name: 'Interest on loans (exempt)', hsnSac: '997113', ratePercent: 0, exempt: true, kind: 'service' },
] as const;
