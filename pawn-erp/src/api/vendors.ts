import { api, withBranch } from './client';

export type PaymentMode = 'cash' | 'bank' | 'upi';

export interface Vendor {
  id: number;
  branchId: number;
  name: string;
  mobileNo: string;
  gstin: string;
  address: string;
  openingBalance: number;
  isActive: boolean;
  balanceDue: number;
  totalBills?: number;
  totalPayments?: number;
  lastTxnDate?: string | null;
}

export interface VendorLedgerRow {
  id: number;
  txnDate: string;
  kind: 'bill' | 'payment';
  amount: number;
  paymentMode: PaymentMode | null;
  reference: string;
  description: string;
  bill: number;
  payment: number;
  balance: number;
}

export interface VendorLedger {
  vendor: Vendor;
  fromDate: string | null;
  toDate: string | null;
  openingBalance: number;
  items: VendorLedgerRow[];
  totalBills: number;
  totalPayments: number;
  closingBalance: number;
}

export interface VendorInput {
  name: string;
  mobileNo?: string;
  gstin?: string;
  address?: string;
  openingBalance?: number;
}

export interface VendorTxnInput {
  txnDate: string;
  amount: number;
  reference?: string;
  description?: string;
}

export const vendorsApi = {
  list: (branchId: number, includeInactive = false) =>
    api.get<{ items: Vendor[]; totalDue: number }>(
      withBranch(`/vendors${includeInactive ? '?includeInactive=1' : ''}`, branchId)
    ),
  get: (id: number) => api.get<Vendor>(`/vendors/${id}`),
  create: (branchId: number, data: VendorInput) => api.post<Vendor>('/vendors', { ...data, branchId }),
  update: (id: number, data: Partial<VendorInput>) => api.put<Vendor>(`/vendors/${id}`, data),
  setActive: (id: number, isActive: boolean) => api.post<Vendor>(`/vendors/${id}/active`, { isActive }),
  ledger: (id: number, fromDate?: string, toDate?: string) => {
    const q = new URLSearchParams();
    if (fromDate) q.set('fromDate', fromDate);
    if (toDate) q.set('toDate', toDate);
    const qs = q.toString();
    return api.get<VendorLedger>(`/vendors/${id}/ledger${qs ? `?${qs}` : ''}`);
  },
  addBill: (id: number, data: VendorTxnInput) => api.post(`/vendors/${id}/bills`, data),
  addPayment: (id: number, data: VendorTxnInput & { paymentMode: PaymentMode }) =>
    api.post(`/vendors/${id}/payments`, data),
};

export const vendorTxnApi = {
  /** Correct a bill or payment (the kind cannot change). */
  update: (vendorId: number, txnId: number, data: VendorTxnInput & { paymentMode?: PaymentMode }) =>
    api.put(`/vendors/${vendorId}/transactions/${txnId}`, data),
  remove: (vendorId: number, txnId: number) => api.delete(`/vendors/${vendorId}/transactions/${txnId}`),
  /** Cash the drawer should hold on a date (for the cash payment warning). */
  cashAvailable: (branchId: number, date: string) =>
    api.get<{ date: string; drawerCash: number }>(withBranch(`/vendors/cash-available?date=${date}`, branchId)),
};
