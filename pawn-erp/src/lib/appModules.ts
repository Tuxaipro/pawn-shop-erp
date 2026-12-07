export type OptionalModuleKey =
  | 'bankLoans'
  | 'auctions'
  | 'investments'
  | 'gl'
  | 'notifications';

export type ModuleFlags = Record<OptionalModuleKey, boolean>;

export type NavGroup = 'counter' | 'vault' | 'books' | 'setup';

export type AppRole = 'SUPER_ADMIN' | 'BRANCH_MANAGER' | 'CASHIER' | 'APPRAISER' | 'ACCOUNTANT' | 'AUDITOR';

export interface AppModule {
  path: string;
  /** Sidebar group, as in the redesign: Counter, Vault & bank, Books, Setup */
  group: NavGroup;
  labelKey: string;
  icon: string;
  optional?: OptionalModuleKey;
  /** Roles that see this item (from the redesign's role matrix); none = everyone */
  roles?: AppRole[];
  /** Shown only when the shop's plan includes this feature */
  feature?: string;
}

const SA: AppRole = 'SUPER_ADMIN';
const BM: AppRole = 'BRANCH_MANAGER';
const C: AppRole = 'CASHIER';
const AP: AppRole = 'APPRAISER';
const AC: AppRole = 'ACCOUNTANT';
const AU: AppRole = 'AUDITOR';

/** Sidebar, in the redesign's order. Role lists follow the redesign's "who sees what" matrix. */
export const APP_MODULES: AppModule[] = [
  { path: '/', labelKey: 'nav.dashboard', icon: 'dashboard', group: 'counter' },
  { path: '/approvals', labelKey: 'nav.approvals', icon: 'approvals', feature: 'approvals', group: 'counter', roles: [SA, BM] },
  { path: '/loans', labelKey: 'nav.pledges', icon: 'pledges', group: 'counter' },
  { path: '/part-payments', labelKey: 'nav.collections', icon: 'collections', group: 'counter', roles: [SA, BM, C] },
  { path: '/renewals', labelKey: 'nav.renew_close', icon: 'renew', group: 'counter', roles: [SA, BM, C] },
  { path: '/customers', labelKey: 'nav.customers', icon: 'customers', group: 'counter' },
  { path: '/upi', labelKey: 'nav.upi', icon: 'upi', feature: 'upi', group: 'counter', roles: [SA, BM, C] },
  { path: '/vault', labelKey: 'nav.vault', icon: 'vault', feature: 'vault', group: 'vault', roles: [SA, BM, AP, AU] },
  { path: '/bank-loans', labelKey: 'nav.bank_repledge', icon: 'bank', optional: 'bankLoans', group: 'vault', roles: [SA, BM, AU] },
  { path: '/auctions', labelKey: 'nav.auctions', icon: 'auctions', optional: 'auctions', group: 'vault', roles: [SA, BM] },
  { path: '/accounts', labelKey: 'nav.cash_close', icon: 'cash', group: 'books', roles: [SA, BM, C, AC] },
  { path: '/investments', labelKey: 'nav.investments', icon: 'collections', optional: 'investments', group: 'books', roles: [SA, BM, AC] },
  { path: '/pay-advances', labelKey: 'nav.pay_advances', icon: 'customers', group: 'books', roles: [SA, BM, AC] },
  { path: '/reports', labelKey: 'nav.reports_charts', icon: 'reports', group: 'books', roles: [SA, BM, C, AC, AU] },
  { path: '/registers', labelKey: 'nav.registers', icon: 'pledges', feature: 'registers', group: 'books', roles: [SA, BM, AC, AU] },
  { path: '/gst', labelKey: 'nav.gst_tally', icon: 'gst', feature: 'gst', group: 'books', roles: [SA, BM, AC] },
  { path: '/gl', labelKey: 'nav.gl', icon: 'cash', optional: 'gl', group: 'books', roles: [SA, BM, AC] },
  { path: '/masters/rates', labelKey: 'nav.rates_schemes', icon: 'rates', group: 'setup', roles: [SA, BM, AP] },
  { path: '/settings/whatsapp', labelKey: 'nav.whatsapp', icon: 'whatsapp', group: 'setup', roles: [SA, BM] },
  { path: '/settings/branches', labelKey: 'nav.branches', icon: 'branches', group: 'setup', roles: [SA] },
  { path: '/settings/users', labelKey: 'nav.users_roles', icon: 'approvals', group: 'setup', roles: [SA] },
  { path: '/settings/import', labelKey: 'nav.import', icon: 'renew', group: 'setup', roles: [SA] },
  { path: '/settings/subscription', labelKey: 'nav.subscription', icon: 'collections', group: 'setup', roles: [SA] },
  { path: '/settings/organization', labelKey: 'nav.shop_settings', icon: 'settings', group: 'setup', roles: [SA] },
];

export const NAV_GROUPS: NavGroup[] = ['counter', 'vault', 'books', 'setup'];

export const OPTIONAL_MODULE_KEYS: OptionalModuleKey[] = [
  'bankLoans',
  'auctions',
  'investments',
  'gl',
  'notifications',
];

export const DEFAULT_MODULE_FLAGS: ModuleFlags = {
  bankLoans: false,
  auctions: false,
  investments: false,
  gl: false,
  notifications: false,
};

export function isModulePathEnabled(path: string, modules: ModuleFlags): boolean {
  const mod = APP_MODULES.find((m) => m.path === path);
  if (!mod?.optional) return true;
  return modules[mod.optional];
}

export function filterNavModules(
  modules: ModuleFlags,
  role: string | undefined,
  hasFeature: (f: string) => boolean = () => true
): AppModule[] {
  return APP_MODULES.filter((m) => {
    if (m.roles && !(role && m.roles.includes(role as AppRole))) return false;
    if (m.feature && !hasFeature(m.feature)) return false;
    if (m.optional && !modules[m.optional]) return false;
    return true;
  });
}

/** Map route prefix to optional module key for route guards. */
export const ROUTE_MODULE_MAP: Record<string, OptionalModuleKey> = {
  '/bank-loans': 'bankLoans',
  '/repledges': 'bankLoans',
  '/auctions': 'auctions',
  '/investments': 'investments',
  '/gl': 'gl',
  '/notifications': 'notifications',
};

export function moduleForPath(pathname: string): OptionalModuleKey | undefined {
  const entry = Object.entries(ROUTE_MODULE_MAP).find(([prefix]) =>
    pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  return entry?.[1];
}
