import { api, withBranch } from './client';

export interface GstSettings {
  enabled: boolean;
  branch: { id: number; name: string; gstin: string; stateCode: string };
  states: { code: string; name: string }[];
}

export interface TaxCode {
  id: number;
  code: string;
  name: string;
  hsnSac: string;
  ratePercent: number;
  exempt: boolean;
  kind: 'goods' | 'service';
  isActive: boolean;
}

export interface InvoiceLineInput {
  taxCodeId: number;
  description?: string;
  qty?: number;
  unit?: string;
  amount: number;
}

export interface InvoiceInput {
  invoiceDate: string;
  buyerName: string;
  buyerGstin?: string | null;
  buyerAddress?: string;
  placeOfSupply?: string | null;
  inclusive?: boolean;
  loanId?: number | null;
  auctionId?: number | null;
  lines: InvoiceLineInput[];
}

export interface TaxInvoice {
  id: number;
  invoiceNo: string;
  fy: string;
  invoiceDate: string;
  status: 'issued' | 'cancelled';
  cancelReason: string | null;
  seller: { name: string; branch: string; address: string; gstin: string | null; stateCode: string | null; state: string; phone: string };
  buyer: { name: string; gstin: string | null; address: string };
  placeOfSupply: string;
  placeOfSupplyName: string;
  supplyType: 'intra' | 'inter';
  receiptNo: number | null;
  lines: { description: string; hsnSac: string; qty: number; unit: string; taxable: number; ratePercent: number; exempt: boolean; cgst: number; sgst: number; igst: number }[];
  taxable: number;
  exemptAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
}

export interface InvoiceRow {
  id: number;
  invoiceNo: string;
  invoiceDate: string;
  buyerName: string;
  buyerGstin: string | null;
  supplyType: string;
  taxable: number;
  tax: number;
  total: number;
  status: string;
}

export interface LedgerMapItem {
  key: string;
  ledgerName: string;
  parentGroup: string;
  isDefault: boolean;
}

export const gstApi = {
  settings: (branchId: number) => api.get<GstSettings>(withBranch('/gst/settings', branchId)),
  updateSettings: (branchId: number, data: { enabled?: boolean; gstin?: string; stateCode?: string }) => api.put<GstSettings>('/gst/settings', { ...data, branchId }),
  taxCodes: () => api.get<TaxCode[]>('/gst/tax-codes'),
  saveTaxCode: (data: Omit<TaxCode, 'id'> & { id?: number }) => api.post<TaxCode[]>('/gst/tax-codes', data),
  invoices: (branchId: number, p: { from?: string; to?: string; page?: number }) => {
    const qs = new URLSearchParams({ page: String(p.page ?? 1), ...(p.from ? { from: p.from } : {}), ...(p.to ? { to: p.to } : {}) });
    return api.get<{ items: InvoiceRow[]; total: number; totals: { taxable: number; cgst: number; sgst: number; igst: number; total: number } }>(withBranch(`/gst/invoices?${qs}`, branchId));
  },
  invoice: (branchId: number, id: number) => api.get<TaxInvoice>(withBranch(`/gst/invoices/${id}`, branchId)),
  createInvoice: (branchId: number, data: InvoiceInput) => api.post<TaxInvoice>('/gst/invoices', { ...data, branchId }),
  cancelInvoice: (branchId: number, id: number, reason: string) => api.post<TaxInvoice>(`/gst/invoices/${id}/cancel`, { branchId, reason }),
  prefillAuction: (branchId: number, auctionId: number) =>
    api.get<{ buyerName: string; loanId: number; auctionId: number; inclusive: boolean; lines: (InvoiceLineInput & { taxCodeId: number | null })[] }>(withBranch(`/gst/prefill/auction/${auctionId}`, branchId)),
  gstr1: (branchId: number, month: string) =>
    api.get<{ month: string; b2b: unknown[]; b2cs: unknown[]; hsn: unknown[]; exempt: number; docs: { from: string | null; to: string | null; total: number; cancelled: number } }>(withBranch(`/gst/gstr1?month=${month}`, branchId)),
  downloadGstr1: (branchId: number, month: string, section: 'b2b' | 'b2cs' | 'hsn') => api.download(withBranch(`/gst/gstr1?month=${month}&section=${section}`, branchId), `gstr1-${section}-${month}.csv`),
  ledgers: (branchId: number) => api.get<LedgerMapItem[]>(withBranch('/gst/tally/ledgers', branchId)),
  saveLedgers: (branchId: number, items: { key: string; ledgerName: string; parentGroup: string }[]) => api.put<LedgerMapItem[]>('/gst/tally/ledgers', { branchId, items }),
  tallyPreview: (branchId: number, from: string, to: string) =>
    api.get<{ count: number; byType: Record<string, number>; sample: { date: string; type: string; number: string; narration: string; lines: { ledger: string; amount: number }[] }[] }>(withBranch(`/gst/tally/preview?from=${from}&to=${to}`, branchId)),
  downloadVouchers: (branchId: number, from: string, to: string) => api.download(withBranch(`/gst/tally/vouchers.xml?from=${from}&to=${to}`, branchId), `tally-vouchers-${from}-to-${to}.xml`),
  downloadMasters: (branchId: number) => api.download(withBranch('/gst/tally/masters.xml', branchId), 'tally-ledgers.xml'),
  downloadDayBook: (branchId: number, from: string, to: string) => api.download(withBranch(`/gst/daybook.xlsx?from=${from}&to=${to}`, branchId), `day-book-${from}-to-${to}.xlsx`),
};
