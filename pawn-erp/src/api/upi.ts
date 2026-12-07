import { api, withBranch } from './client';

export type UpiPurpose = 'interest' | 'part_payment' | 'closure';
export type IntentStatus = 'created' | 'submitted' | 'confirmed' | 'rejected' | 'expired';

export interface PaymentIntent {
  id: number;
  branchId: number;
  branchName: string;
  loanId: number;
  receiptNo: string;
  customerName: string;
  customerMobile?: string;
  purpose: UpiPurpose;
  amount: number;
  refCode: string;
  status: IntentStatus;
  source: 'counter' | 'portal';
  utr: string | null;
  customerUtr: string | null;
  payeeVpa: string | null;
  payeeName: string | null;
  upiLink: string | null;
  expiresAt: string;
  submittedAt: string | null;
  confirmedAt: string | null;
  rejectReason: string | null;
  appliedRef: string | null;
  createdAt: string;
}

export interface BranchUpi {
  id: number;
  name: string;
  upiVpa: string | null;
  upiPayeeName: string | null;
  upiEnabled: boolean;
}

export interface StatementMatch {
  intentId: number;
  how: 'ref_code' | 'customer_utr' | 'amount';
  sure: boolean;
  utr: string | null;
  receiptNo: string;
  customerName: string;
  purpose: UpiPurpose;
  amount: number;
  refCode: string;
  statement: { line: number; date: string | null; narration: string; credit: number };
}

export interface StatementMatchResult {
  creditsRead: number;
  pendingRequests: number;
  matches: StatementMatch[];
  unmatched: Array<{ line: number; date: string | null; narration: string; credit: number }>;
}

export const upiApi = {
  matchStatement: (branchId: number, file: File) => {
    const fd = new FormData();
    fd.append('file', file, file.name);
    return api.upload<StatementMatchResult>(withBranch('/upi/statement/match', branchId), fd);
  },
  confirmMatches: (items: Array<{ intentId: number; utr: string }>) =>
    api.post<{ confirmed: number; results: Array<{ intentId: number; ok: boolean; error?: string }> }>('/upi/statement/confirm', { items }),
  settings: (branchId: number) => api.get<BranchUpi>(withBranch('/upi/settings', branchId)),
  saveSettings: (branchId: number, data: { upiVpa: string; upiPayeeName: string; upiEnabled: boolean }) =>
    api.put<BranchUpi>('/upi/settings', { ...data, branchId }),
  due: (loanId: number, branchId: number) =>
    api.get<{ interest: number; closure: number; principal: number }>(withBranch(`/upi/due/${loanId}`, branchId)),
  create: (branchId: number, data: { loanId: number; purpose: UpiPurpose; amount?: number }) =>
    api.post<PaymentIntent>('/upi/intents', { ...data, branchId }),
  list: (params: { status?: string; branchId?: number; page?: number }) => {
    const q = new URLSearchParams();
    if (params.status) q.set('status', params.status);
    if (params.branchId) q.set('branchId', String(params.branchId));
    q.set('page', String(params.page ?? 1));
    return api.get<{ items: PaymentIntent[]; total: number; page: number; limit: number }>(`/upi/intents?${q}`);
  },
  count: () => api.get<{ submitted: number }>('/upi/intents/count'),
  get: (id: number) => api.get<PaymentIntent>(`/upi/intents/${id}`),
  confirm: (id: number, utr: string) => api.post<PaymentIntent>(`/upi/intents/${id}/confirm`, { utr }),
  reject: (id: number, reason: string) => api.post<PaymentIntent>(`/upi/intents/${id}/reject`, { reason }),
  release: (loanId: number, branchId: number) => api.post(withBranch(`/upi/loans/${loanId}/release`, branchId), {}),
  report: (from: string, to: string) =>
    api.get<{
      days: Array<{ date: string; branchId: number; branchName: string; count: number; amount: number }>;
      total: number;
      payments: PaymentIntent[];
      unconfirmedOver24h: PaymentIntent[];
    }>(`/upi/reports/collections?from=${from}&to=${to}`),
};
