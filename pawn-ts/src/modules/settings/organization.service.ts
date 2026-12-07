import { prisma } from '../../lib/prisma.js';
import { requireTenantId } from '../../lib/tenant-context.js';
import { backfillQrCodesForOpenLoans } from '../../lib/loan-item-qr.js';
import { dec } from '../../lib/loan-helper.js';
import type { Prisma } from '@prisma/client';
import { encryptField, decryptField } from '../../lib/crypto.js';
import { normalizeTiers, type LtvTier } from '../../lib/valuation.js';
import { isOnPrem } from '../../lib/deployment.js';
import { getEntitlements, type Feature } from '../../lib/entitlements.js';

export interface LendingSettings {
  ltvTiers: LtvTier[];
  blockLoansWithoutRate: boolean;
  atRiskLtvPercent: number;
}

function serializeLending(row: Prisma.OrganizationSettingsGetPayload<object>): LendingSettings {
  return {
    ltvTiers: normalizeTiers(row.ltvTiers),
    blockLoansWithoutRate: row.blockLoansWithoutRate,
    atRiskLtvPercent: Number(row.atRiskLtvPercent),
  };
}

export async function settingsRow() {
  return prisma.organizationSettings.upsert({
    where: { tenantId: requireTenantId() },
    update: {},
    create: { companyName: '', proprietor: '' },
  });
}

export async function getLendingSettings(): Promise<LendingSettings> {
  return serializeLending(await settingsRow());
}

export async function updateLendingSettings(input: Partial<LendingSettings>) {
  await settingsRow();
  const row = await prisma.organizationSettings.update({
    where: { tenantId: requireTenantId() },
    data: {
      ...(input.ltvTiers ? { ltvTiers: normalizeTiers(input.ltvTiers) as unknown as Prisma.InputJsonValue } : {}),
      ...(input.blockLoansWithoutRate !== undefined ? { blockLoansWithoutRate: input.blockLoansWithoutRate } : {}),
      ...(input.atRiskLtvPercent !== undefined ? { atRiskLtvPercent: input.atRiskLtvPercent } : {}),
    },
  });
  return serializeLending(row);
}

/** Internal only: the shop's WhatsApp sender with decrypted secrets. Never send to the browser. */
export async function getWhatsappConfig() {
  const row = await settingsRow();
  return {
    mode: row.whatsappMode === 'own' ? ('own' as const) : ('shared' as const),
    shopName: row.companyName,
    notificationsEnabled: (await effectiveModules(row)).notifications,
    phoneNumberId: row.waPhoneNumberId ?? '',
    businessAccountId: row.waBusinessAccountId ?? '',
    accessToken: row.waAccessTokenEnc ? decryptField(row.waAccessTokenEnc) : '',
    appSecret: row.waAppSecretEnc ? decryptField(row.waAppSecretEnc) : '',
  };
}

export async function updateWhatsappSettings(input: {
  mode?: 'shared' | 'own';
  phoneNumberId?: string;
  businessAccountId?: string;
  /** New token; omit to keep the stored one, '' to remove it. */
  accessToken?: string;
  appSecret?: string;
}) {
  await settingsRow();
  const row = await prisma.organizationSettings.update({
    where: { tenantId: requireTenantId() },
    data: {
      ...(input.mode ? { whatsappMode: input.mode } : {}),
      ...(input.phoneNumberId !== undefined ? { waPhoneNumberId: input.phoneNumberId || null } : {}),
      ...(input.businessAccountId !== undefined ? { waBusinessAccountId: input.businessAccountId || null } : {}),
      ...(input.accessToken !== undefined
        ? { waAccessTokenEnc: input.accessToken ? encryptField(input.accessToken) : null }
        : {}),
      ...(input.appSecret !== undefined
        ? { waAppSecretEnc: input.appSecret ? encryptField(input.appSecret) : null }
        : {}),
    },
  });
  return serializeRow(row).whatsapp;
}

export const MIN_DASHBOARD_REFRESH_SECONDS = 30;
export const DEFAULT_DASHBOARD_REFRESH_SECONDS = 60;
export const DEFAULT_SESSION_TIMEOUT_MINUTES = 30;
export const MIN_SESSION_TIMEOUT_MINUTES = 5;
export const MAX_SESSION_TIMEOUT_MINUTES = 480;

export type ModuleFlags = {
  bankLoans: boolean;
  auctions: boolean;
  investments: boolean;
  gl: boolean;
  notifications: boolean;
};

function serializeModules(row: {
  moduleBankLoansEnabled: boolean;
  moduleAuctionsEnabled: boolean;
  moduleInvestmentsEnabled: boolean;
  moduleGlEnabled: boolean;
  moduleNotificationsEnabled: boolean;
}): ModuleFlags {
  return {
    bankLoans: row.moduleBankLoansEnabled,
    auctions: row.moduleAuctionsEnabled,
    investments: row.moduleInvestmentsEnabled,
    gl: row.moduleGlEnabled,
    notifications: row.moduleNotificationsEnabled,
  };
}

/** Plan / licence feature that each optional module needs. */
const MODULE_FEATURE: Record<keyof ModuleFlags, Feature> = {
  bankLoans: 'repledge',
  auctions: 'auctions',
  investments: 'investments',
  gl: 'gl',
  notifications: 'whatsapp',
};

/**
 * Which optional modules are actually on.
 * - saas (subscription): the plan decides; the shop has no switches of its own.
 * - onprem (standalone): the shop switches modules on or off, within what the licence includes.
 */
async function effectiveModules(row: Parameters<typeof serializeModules>[0]): Promise<ModuleFlags> {
  const stored = serializeModules(row);
  const { features } = await getEntitlements(requireTenantId());
  const onPrem = isOnPrem();
  return Object.fromEntries(
    (Object.keys(stored) as (keyof ModuleFlags)[]).map((k) => {
      const inPlan = features.includes(MODULE_FEATURE[k]);
      return [k, onPrem ? stored[k] && inPlan : inPlan];
    })
  ) as ModuleFlags;
}

const ALL_LANGUAGES = ['en', 'ta', 'ml', 'kn', 'te', 'hi'];

/** Languages offered in the switcher; English always included. Default: English and Tamil. */
export function supportedLanguages(v: unknown): string[] {
  const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && ALL_LANGUAGES.includes(x)) : ['en', 'ta'];
  return ['en', ...list.filter((l) => l !== 'en')];
}

function serializeRow(row: Prisma.OrganizationSettingsGetPayload<object>) {
  return {
    companyName: row.companyName,
    proprietor: row.proprietor,
    logoUrl: row.logoUrl ?? '',
    receiptLanguage: row.receiptLanguage,
    supportedLanguages: supportedLanguages(row.supportedLanguages),
    vault: { mode: row.vaultMode, scanToRelease: row.vaultScanToRelease },
    gstEnabled: row.gstEnabled,
    dashboardRefreshSeconds: row.dashboardRefreshSeconds,
    sessionTimeoutMinutes: row.sessionTimeoutMinutes,
    qrCodesEnabled: row.qrCodesEnabled,
    cashLimit: Number(row.cashLimit),
    modules: serializeModules(row),
    lending: serializeLending(row),
    whatsapp: {
      mode: row.whatsappMode as 'shared' | 'own',
      phoneNumberId: row.waPhoneNumberId ?? '',
      businessAccountId: row.waBusinessAccountId ?? '',
      // Secrets are never returned, only whether they are set.
      hasAccessToken: !!row.waAccessTokenEnc,
      hasAppSecret: !!row.waAppSecretEnc,
    },
    updatedOn: row.updatedOn.toISOString(),
  };
}

export async function getOrganizationSettings() {
  const row = await prisma.organizationSettings.upsert({
    where: { tenantId: requireTenantId() },
    update: {},
    create: {
      companyName: '',
      proprietor: '',
      dashboardRefreshSeconds: DEFAULT_DASHBOARD_REFRESH_SECONDS,
      sessionTimeoutMinutes: DEFAULT_SESSION_TIMEOUT_MINUTES,
    },
  });
  return { ...serializeRow(row), modules: await effectiveModules(row) };
}

export async function getSessionTimeoutMinutes(): Promise<number> {
  const row = await prisma.organizationSettings.findUnique({ where: { tenantId: requireTenantId() } });
  return row?.sessionTimeoutMinutes ?? DEFAULT_SESSION_TIMEOUT_MINUTES;
}

export async function getCashLimit(): Promise<number> {
  const row = await prisma.organizationSettings.findUnique({ where: { tenantId: requireTenantId() } });
  return row?.cashLimit ? dec(row.cashLimit) : 0;
}

export async function updateOrganizationSettings(input: {
  companyName?: string;
  proprietor?: string;
  logoUrl?: string;
  receiptLanguage?: string;
  dashboardRefreshSeconds?: number;
  sessionTimeoutMinutes?: number;
  qrCodesEnabled?: boolean;
  cashLimit?: number;
  supportedLanguages?: string[];
  modules?: Partial<ModuleFlags>;
}) {
  // On a subscription the plan decides the optional modules; the shop's switches apply only on-prem.
  const modules = isOnPrem() ? input.modules : undefined;
  const row = await prisma.organizationSettings.upsert({
    where: { tenantId: requireTenantId() },
    update: {
      ...(input.companyName !== undefined ? { companyName: input.companyName } : {}),
      ...(input.proprietor !== undefined ? { proprietor: input.proprietor } : {}),
      ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl || null } : {}),
      ...(input.receiptLanguage !== undefined ? { receiptLanguage: input.receiptLanguage } : {}),
      ...(input.dashboardRefreshSeconds !== undefined
        ? { dashboardRefreshSeconds: input.dashboardRefreshSeconds }
        : {}),
      ...(input.sessionTimeoutMinutes !== undefined
        ? { sessionTimeoutMinutes: input.sessionTimeoutMinutes }
        : {}),
      ...(input.qrCodesEnabled !== undefined ? { qrCodesEnabled: input.qrCodesEnabled } : {}),
      ...(input.cashLimit !== undefined ? { cashLimit: input.cashLimit } : {}),
      ...(input.supportedLanguages !== undefined ? { supportedLanguages: supportedLanguages(input.supportedLanguages) } : {}),
      ...(modules?.bankLoans !== undefined
        ? { moduleBankLoansEnabled: modules.bankLoans }
        : {}),
      ...(modules?.auctions !== undefined
        ? { moduleAuctionsEnabled: modules.auctions }
        : {}),
      ...(modules?.investments !== undefined
        ? { moduleInvestmentsEnabled: modules.investments }
        : {}),
      ...(modules?.gl !== undefined ? { moduleGlEnabled: modules.gl } : {}),
      ...(modules?.notifications !== undefined
        ? { moduleNotificationsEnabled: modules.notifications }
        : {}),
    },
    create: {
      companyName: input.companyName ?? '',
      proprietor: input.proprietor ?? '',
      logoUrl: input.logoUrl || null,
      receiptLanguage: input.receiptLanguage ?? 'ta',
      dashboardRefreshSeconds:
        input.dashboardRefreshSeconds ?? DEFAULT_DASHBOARD_REFRESH_SECONDS,
      sessionTimeoutMinutes:
        input.sessionTimeoutMinutes ?? DEFAULT_SESSION_TIMEOUT_MINUTES,
      qrCodesEnabled: input.qrCodesEnabled ?? false,
      cashLimit: input.cashLimit ?? 500000,
      moduleBankLoansEnabled: modules?.bankLoans ?? false,
      moduleAuctionsEnabled: modules?.auctions ?? false,
      moduleInvestmentsEnabled: modules?.investments ?? false,
      moduleGlEnabled: modules?.gl ?? false,
      moduleNotificationsEnabled: modules?.notifications ?? false,
    },
  });
  if (input.qrCodesEnabled === true) {
    void backfillQrCodesForOpenLoans();
  }
  return { ...serializeRow(row), modules: await effectiveModules(row) };
}
