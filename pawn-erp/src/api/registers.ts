import { api, withBranch } from './client';

export type StateCode = 'TN' | 'KL' | 'KA' | 'AP';
export type RegisterCode = 'pledge_register' | 'pawn_ticket' | 'notice_of_sale' | 'account_of_sale' | 'licence';
export interface Bilingual {
  en: string;
  local: string;
}

export interface RegistersOverview {
  state: StateCode;
  branchState: StateCode | null;
  stateInfo: { name: string; lang: string; act: string; font: string };
  states: { code: StateCode; name: string }[];
  templates: { code: RegisterCode; formNo: string | null; title: Bilingual; holds: string; period: 'daily' | 'per_loan' | 'per_auction' | 'yearly' }[];
  licence: { licenceNo: string | null; licenceExpiry: string | null; daysLeft: number | null; remind: boolean };
  interestCapMonthly: number | null;
}

export interface RegisterData {
  template: { code: RegisterCode; formNo: string | null; title: Bilingual; columns: { key: string; label: Bilingual; width: number; kind: string }[] };
  state: { name: string; lang: string; act: string; font: string };
  shop: { name: string; branch: string; address: string; licenceNo: string | null; gstin: string | null };
  from: string;
  to: string;
  rows: Record<string, string | number | null>[];
  totals: Record<string, number>;
}

const qs = (p: { state?: string; from?: string; to?: string }) =>
  new URLSearchParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v)) as Record<string, string>).toString();

export const registersApi = {
  overview: (branchId: number, state?: StateCode) => api.get<RegistersOverview>(withBranch(`/registers?${qs({ state })}`, branchId)),
  rows: (branchId: number, code: RegisterCode, p: { state?: string; from?: string; to?: string }) => api.get<RegisterData>(withBranch(`/registers/${code}?${qs(p)}`, branchId)),
  downloadXlsx: (branchId: number, code: RegisterCode, p: { state?: string; from?: string; to?: string }) =>
    api.download(withBranch(`/registers/${code}/xlsx?${qs(p)}`, branchId), `${code}-${p.state ?? ''}-${p.from ?? ''}.xlsx`),
  licenceReminders: () => api.get<{ branchId: number; branch: string; licenceNo: string | null; expiry: string; daysLeft: number }[]>('/dashboard/licence-reminders'),
};
