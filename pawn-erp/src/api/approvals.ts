import { api, withBranch } from './client';

export type ApprovalStatus = 'pending' | 'processing' | 'approved' | 'rejected' | 'expired' | 'failed';
export type ApprovalType =
  | 'loan_ltv_override'
  | 'loan_large'
  | 'loan_edit'
  | 'loan_delete'
  | 'interest_waiver'
  | 'auction_sale'
  | 'cash_over_limit';
export type Role = 'SUPER_ADMIN' | 'BRANCH_MANAGER' | 'CASHIER' | 'APPRAISER' | 'ACCOUNTANT' | 'AUDITOR';

export interface ApprovalRequestItem {
  id: number;
  branchId: number | null;
  types: ApprovalType[];
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  amount: number | null;
  status: ApprovalStatus;
  requestedBy: number;
  requestedByName?: string;
  requestedAt: string;
  decidedBy: number | null;
  decidedByName?: string | null;
  decidedAt: string | null;
  comment: string | null;
  expiresAt: string;
  error: string | null;
  approverRoles?: Role[];
}

export interface ApprovalRule {
  type: ApprovalType;
  thresholdAmount: number | null;
  approverRoles: Role[];
  enabled: boolean;
}

export const approvalsApi = {
  list: (params: { status?: ApprovalStatus; page?: number; branchId?: number }) => {
    const q = new URLSearchParams();
    if (params.status) q.set('status', params.status);
    q.set('page', String(params.page ?? 1));
    const path = `/approvals?${q}`;
    return api.get<{ items: ApprovalRequestItem[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>(
      params.branchId ? withBranch(path, params.branchId) : path
    );
  },
  count: () => api.get<{ pending: number }>('/approvals/count'),
  decide: (id: number, decision: 'approve' | 'reject', comment?: string) =>
    api.post<{ id: number; status: ApprovalStatus; error: string | null }>(`/approvals/${id}/decide`, { decision, comment }),
  rules: () => api.get<ApprovalRule[]>('/approvals/rules'),
  updateRule: (type: ApprovalType, data: Partial<Omit<ApprovalRule, 'type'>>) =>
    api.put<ApprovalRule>(`/approvals/rules/${type}`, data),
};
