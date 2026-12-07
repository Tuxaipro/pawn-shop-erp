import { api } from './client';

export interface SubscriptionInfo {
  mode: 'saas' | 'licence' | 'not_connected';
  status?: string;
  plan?: { code: string; name: string; includedBranches: number; extraBranchPrice: number; maxBranches: number | null; maxStaff: number | null } | null;
  cycle?: 'monthly' | 'yearly';
  branches?: number;
  charge?: { amount: number; lines: { label: string; amount: number }[] } | null;
  nextCharge?: number | null;
  nextChargeOn?: string | null;
  yearly?: { monthlyYear: number; yearly: number; saving: number } | null;
  autopay?: { gateway: string | null; status: string; max: number | null; expiry: string | null };
  openReceipt?: { id: number; number: string; amount: number; status: string; reason: string | null; nextRetryOn: string | null; dueOn: string | null } | null;
  graceUntil?: string | null;
  usage?: { branches: number; staff: number; whatsapp: number; openLoans: number } | null;
  receipts?: { id: number; number: string; date: string; description: string; amount: number; status: string }[];
  plans?: { code: string; name: string; monthly: number; includedBranches: number; extraBranchPrice: number; maxBranches: number | null }[];
  support?: { phone: string; email: string };
  licence?: { state: string; customerName?: string; expiresOn?: string; maxBranches?: number };
}

export const subscriptionApi = {
  get: () => api.get<SubscriptionInfo>('/subscription'),
  payNow: () => api.post<{ url: string }>('/subscription/pay-now', {}),
  change: (data: { planCode?: string; cycle?: 'monthly' | 'yearly'; branches?: number }) =>
    api.post<{ adjustment: number; nextCharge: number; mandateUrl: string | null }>('/subscription/change', data),
  mandate: () => api.post<{ url: string }>('/subscription/mandate', {}),
  receiptLink: (id: number) => api.get<{ url: string }>(`/subscription/receipts/${id}/pdf-link`),
};
