import { api, withBranch } from './client';

export type KycDocumentType = 'signature' | 'aadhaar' | 'pan' | 'address_proof' | 'photo_id' | 'other';

export interface KycDocument {
  id: number;
  documentType: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  fileUrl: string;
  uploadedOn: string;
}

export interface Customer {
  id: number;
  customerId: number;
  name: string;
  fatherHusbandName: string;
  photoImage: string;
  photoUrl: string | null;
  address1: string;
  address2: string;
  mobileNo: string;
  whatsappNo: string;
  email: string;
  city: string;
  state: string;
  country: string;
  pinCode: string;
  /** Always '' from the API; the full number is never sent (see revealAadhaar). */
  aadhaarNo: string;
  aadhaarMasked: string;
  hasAadhaar: boolean;
  whatsappOptIn: boolean;
  whatsappOptInAt: string | null;
  panNo: string;
  occupation: string;
  nomineeName: string;
  nomineeRelation: string;
  nomineeMobile: string;
  referenceName: string;
  referenceRelation: string;
  referenceMobile: string;
  isBlacklisted: boolean;
  blacklistReason: string;
  blacklistedAt: string | null;
  preferredLanguage: 'en' | 'ta';
  kycDocuments: KycDocument[];
  isDeleted: boolean;
  createdOn: string;
  updatedOn: string;
}

export interface CustomerListResponse {
  items: (Customer & { openLoans?: number; openAmount?: number; lastVisit?: string | null; kycComplete?: boolean })[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CustomerFormData {
  customerId?: number;
  name: string;
  fatherHusbandName: string;
  address1: string;
  address2?: string;
  mobileNo?: string;
  whatsappNo?: string;
  email?: string;
  city: string;
  state: string;
  country?: string;
  pinCode: string;
  /** Only when entering or replacing the number. */
  aadhaarNo?: string;
  clearAadhaar?: boolean;
  whatsappOptIn?: boolean;
  /** WhatsApp and portal language */
  preferredLanguage?: string;
  panNo?: string;
  occupation?: string;
  nomineeName?: string;
  nomineeRelation?: string;
  nomineeMobile?: string;
  referenceName?: string;
  referenceRelation?: string;
  referenceMobile?: string;
  isBlacklisted?: boolean;
  blacklistReason?: string;
}

export interface CustomerActivity {
  id: number;
  action: string;
  description: string;
  metadata: Record<string, unknown> | null;
  performedBy: number | null;
  createdOn: string;
}

export type StatementEventType =
  | 'loan_given'
  | 'renewal_new'
  | 'advance_interest'
  | 'renewal_fee'
  | 'part_payment'
  | 'closure'
  | 'renewal_close'
  | 'auction_sale'
  | 'auction_refund'
  | 'auction_refund_pending'
  | 'auction_deficit';

/** One money event. Debit: shop gave / customer owes more. Credit: customer paid. */
export interface StatementEvent {
  date: string;
  type: StatementEventType;
  loanId: number;
  invoiceNo: number;
  debit: number;
  credit: number;
  principalPart: number;
  interestPart: number;
  mode: string | null;
  linkedInvoiceNo: number | null;
  amount: number | null;
  loanBalance: number;
  /** Principal outstanding on all loans after the event */
  balance: number;
}

export interface CustomerStatement {
  shop: { name: string; branch: string; address: string; licenceNo: string };
  customer: { id: number; customerId: number; name: string; fatherHusbandName: string; mobileNo: string; address: string };
  from: string;
  to: string;
  asOf: string;
  openingBalance: number;
  closingBalance: number;
  events: StatementEvent[];
  totals: {
    borrowed: number;
    repaid: number;
    principalRepaid: number;
    interestPaid: number;
    fees: number;
    refunded: number;
    totalDebit: number;
    totalCredit: number;
  };
  openLoans: Array<{
    loanId: number;
    invoiceNo: number;
    loanDate: string;
    dueDate: string;
    principal: number;
    interestDue: number;
    payableToday: number;
  }>;
}

export type CustomerFilter = 'open_loans' | 'kyc_incomplete' | 'watchlist' | 'no_whatsapp';

export const customersApi = {
  list: (params: {
    page?: number;
    limit?: number;
    search?: string;
    mobile?: string;
    blacklisted?: boolean;
    filter?: CustomerFilter;
  }) => {
    const q = new URLSearchParams();
    if (params.filter) q.set('filter', params.filter);
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    if (params.search) q.set('search', params.search);
    if (params.mobile) q.set('mobile', params.mobile);
    if (params.blacklisted !== undefined) q.set('blacklisted', String(params.blacklisted));
    const qs = q.toString();
    return api.get<CustomerListResponse>(`/customers${qs ? `?${qs}` : ''}`);
  },
  get: (id: number) => api.get<Customer>(`/customers/${id}`),
  /** Full Aadhaar number (owner/manager only; every view is audit-logged). */
  revealAadhaar: (id: number, reason: string) =>
    api.get<{ aadhaarNo: string }>(`/customers/${id}/aadhaar?reason=${encodeURIComponent(reason)}`),
  nextId: () => api.get<{ customerId: number }>('/customers/next-id'),
  search: (q: string) =>
    api.get<
      Array<{
        id: number;
        customerId: number;
        label: string;
        name: string;
        fatherHusbandName: string;
        mobileNo: string;
        photoUrl: string | null;
        isBlacklisted: boolean;
      }>
    >(`/customers/search?q=${encodeURIComponent(q)}`),
  create: (data: CustomerFormData) => api.post<Customer>('/customers', data),
  update: (id: number, data: Omit<CustomerFormData, 'customerId'>) =>
    api.put<Customer>(`/customers/${id}`, data),
  delete: (id: number) => api.delete<{ id: number; deleted: boolean }>(`/customers/${id}`),
  uploadPhoto: (id: number, file: File) => {
    const fd = new FormData();
    fd.append('photo', file);
    return api.upload<Customer>(`/customers/${id}/photo`, fd);
  },
  uploadKyc: (id: number, documentType: KycDocumentType, file: File) => {
    const fd = new FormData();
    fd.append('document', file);
    fd.append('documentType', documentType);
    return api.upload<Customer>(`/customers/${id}/kyc`, fd);
  },
  deleteKyc: (customerId: number, docId: number) =>
    api.delete<Customer>(`/customers/${customerId}/kyc/${docId}`),
  activities: (id: number) => api.get<CustomerActivity[]>(`/customers/${id}/activities`),
  statement: (id: number, branchId: number, range: { from?: string; to?: string }) => {
    const q = new URLSearchParams();
    if (range.from) q.set('from', range.from);
    if (range.to) q.set('to', range.to);
    const qs = q.toString();
    return api.get<CustomerStatement>(withBranch(`/customers/${id}/statement${qs ? `?${qs}` : ''}`, branchId));
  },
};
