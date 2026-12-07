import { createContext, useContext, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { settingsApi } from '../api/settings';
import { entitlementsApi, type Entitlements, type Feature } from '../api/entitlements';
import {
  DEFAULT_MODULE_FLAGS,
  type ModuleFlags,
  type OptionalModuleKey,
  isModulePathEnabled,
  moduleForPath,
} from '../lib/appModules';
import { normalizeDashboardRefreshSeconds } from '../lib/dashboardRefresh';

export type { OptionalModuleKey, ModuleFlags };

interface ModuleSettingsContextValue {
  modules: ModuleFlags;
  dashboardRefreshSeconds: number;
  sessionTimeoutMinutes: number;
  qrCodesEnabled: boolean;
  companyName: string;
  logoUrl: string;
  receiptLanguage: string;
  isLoading: boolean;
  isModuleEnabled: (key: OptionalModuleKey) => boolean;
  isPathEnabled: (path: string) => boolean;
  /** What the shop's plan includes (everything when no plan is stored) */
  hasFeature: (f: Feature) => boolean;
  /** Feature an optional module needs from the plan / licence */
  moduleFeature: (key: OptionalModuleKey) => Feature;
  entitlements: Entitlements | null;
}

/** Optional modules the shop can switch on only if the plan includes them. */
const MODULE_FEATURE: Record<OptionalModuleKey, Feature> = {
  bankLoans: 'repledge',
  auctions: 'auctions',
  investments: 'investments',
  gl: 'gl',
  notifications: 'whatsapp',
};

const ModuleSettingsContext = createContext<ModuleSettingsContextValue | null>(null);

export function ModuleSettingsProvider({ children }: { children: ReactNode }) {
  const { data, isLoading } = useQuery({
    queryKey: ['settings', 'organization'],
    queryFn: () => settingsApi.getOrganization(),
    staleTime: 60_000,
  });

  const { data: ent } = useQuery({
    queryKey: ['entitlements'],
    queryFn: () => entitlementsApi.get(),
    staleTime: 5 * 60_000,
  });
  const hasFeature = (f: Feature) => !ent || ent.features.includes(f);
  const shopModules: ModuleFlags = data?.modules ?? DEFAULT_MODULE_FLAGS;
  const modules = Object.fromEntries(
    Object.entries(shopModules).map(([k, on]) => [k, on && hasFeature(MODULE_FEATURE[k as OptionalModuleKey])])
  ) as ModuleFlags;
  const dashboardRefreshSeconds = normalizeDashboardRefreshSeconds(
    data?.dashboardRefreshSeconds
  );
  const sessionTimeoutMinutes = data?.sessionTimeoutMinutes ?? 30;
  const qrCodesEnabled = data?.qrCodesEnabled ?? false;
  const companyName = data?.companyName ?? '';
  const logoUrl = data?.logoUrl ?? '';
  const receiptLanguage = data?.receiptLanguage || 'ta';

  const value: ModuleSettingsContextValue = {
    modules,
    dashboardRefreshSeconds,
    sessionTimeoutMinutes,
    qrCodesEnabled,
    companyName,
    logoUrl,
    receiptLanguage,
    isLoading,
    isModuleEnabled: (key) => modules[key],
    isPathEnabled: (path) => isModulePathEnabled(path, modules),
    hasFeature,
    moduleFeature: (key) => MODULE_FEATURE[key],
    entitlements: ent ?? null,
  };

  return (
    <ModuleSettingsContext.Provider value={value}>{children}</ModuleSettingsContext.Provider>
  );
}

export function useModuleSettings() {
  const ctx = useContext(ModuleSettingsContext);
  if (!ctx) {
    throw new Error('useModuleSettings must be used within ModuleSettingsProvider');
  }
  return ctx;
}

export function useOptionalRouteAllowed(pathname: string): boolean {
  const { modules, isLoading } = useModuleSettings();
  if (isLoading) return true;
  const key = moduleForPath(pathname);
  if (!key) return true;
  return modules[key];
}
