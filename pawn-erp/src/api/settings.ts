import { api } from './client';
import type { ModuleFlags } from '../lib/appModules';

export interface OrganizationSettings {
  companyName: string;
  proprietor: string;
  logoUrl: string;
  receiptLanguage: string;
  /** Languages in the switcher (always includes en) */
  supportedLanguages: string[];
  vault?: { mode: 'simple' | 'full'; scanToRelease: boolean };
  gstEnabled?: boolean;
  dashboardRefreshSeconds: number;
  sessionTimeoutMinutes: number;
  qrCodesEnabled: boolean;
  cashLimit: number;
  modules: ModuleFlags;
  lending?: LendingSettings;
  whatsapp?: WhatsappSettings;
  updatedOn?: string;
}

export interface LtvTier {
  upTo: number | null;
  percent: number;
}

export interface LendingSettings {
  ltvTiers: LtvTier[];
  blockLoansWithoutRate: boolean;
  atRiskLtvPercent: number;
}

export interface WhatsappSettings {
  mode: 'shared' | 'own';
  phoneNumberId: string;
  businessAccountId: string;
  hasAccessToken: boolean;
  hasAppSecret: boolean;
}

export interface WhatsappSettingsInput {
  mode?: 'shared' | 'own';
  phoneNumberId?: string;
  businessAccountId?: string;
  accessToken?: string;
  appSecret?: string;
}

export type AppPreferencesInput = {
  dashboardRefreshSeconds?: number;
  sessionTimeoutMinutes?: number;
  qrCodesEnabled?: boolean;
  cashLimit?: number;
  receiptLanguage?: string;
  supportedLanguages?: string[];
  modules?: Partial<ModuleFlags>;
};

export type OrganizationProfileInput = {
  companyName: string;
  proprietor?: string;
  logoUrl?: string;
};

export const settingsApi = {
  getOrganization: () => api.get<OrganizationSettings>('/settings/organization'),
  updateOrganization: (data: OrganizationProfileInput) =>
    api.put<OrganizationSettings>('/settings/organization', data),
  updatePreferences: (data: AppPreferencesInput) =>
    api.put<OrganizationSettings>('/settings/preferences', data),
  getLending: () => api.get<LendingSettings>('/settings/lending'),
  updateLending: (data: Partial<LendingSettings>) => api.put<LendingSettings>('/settings/lending', data),
  updateWhatsapp: (data: WhatsappSettingsInput) => api.put<WhatsappSettings>('/settings/whatsapp', data),
};

/** Opening capital and earlier years' profit of one branch (for the balance sheet). */
export interface OpeningEquityRow {
  branchId: number;
  branchCode: string;
  branchName: string;
  asOfDate: string | null;
  openingCapital: number;
  retainedEarnings: number;
  notes: string;
  updatedOn: string | null;
}

export interface OpeningEquityInput {
  asOfDate: string;
  openingCapital: number;
  retainedEarnings: number;
  notes?: string;
}

export const openingEquityApi = {
  list: () => api.get<OpeningEquityRow[]>('/settings/opening-equity'),
  save: (branchId: number, data: OpeningEquityInput) =>
    api.put<OpeningEquityRow>(`/settings/opening-equity/${branchId}`, data),
};
