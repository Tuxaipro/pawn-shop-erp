export type OptionalModuleKey =
  | 'bankLoans'
  | 'auctions'
  | 'investments'
  | 'gl'
  | 'notifications';

export type ModuleFlags = Record<OptionalModuleKey, boolean>;

/**
 * Left menu sections. "top" (Home) and "bottom" (Users & roles, Settings) have no heading;
 * "lookup" holds Pledges and Customers for back-office roles that only look things up.
 */
export type NavGroup = 'top' | 'counter' | 'vault' | 'money' | 'reports' | 'lookup' | 'bottom';

export type AppRole = 'SUPER_ADMIN' | 'BRANCH_MANAGER' | 'CASHIER' | 'APPRAISER' | 'ACCOUNTANT' | 'AUDITOR';

export interface AppModule {
  path: string;
  group: NavGroup;
  labelKey: string;
  icon: string;
  optional?: OptionalModuleKey;
  /** Roles that see this item; none = everyone */
  roles?: AppRole[];
  /** Shown only when the shop's plan includes this feature */
  feature?: string;
  /** These roles find the item under Look-up instead of its own group (they only read it). */
  lookupFor?: AppRole[];
  /** A different first page for some roles (e.g. a branch manager's Settings opens WhatsApp). */
  pathFor?: Partial<Record<AppRole, string>>;
  /** Also highlighted on these paths (e.g. Settings on every settings page). */
  activePrefixes?: string[];
  /** Not highlighted on these paths, even when they start with an active prefix. */
  inactivePaths?: string[];
}

const SA: AppRole = 'SUPER_ADMIN';
const BM: AppRole = 'BRANCH_MANAGER';
const C: AppRole = 'CASHIER';
const AP: AppRole = 'APPRAISER';
const AC: AppRole = 'ACCOUNTANT';
const AU: AppRole = 'AUDITOR';

/** Every left-menu item, in its order within a group. */
export const APP_MODULES: AppModule[] = [
  { path: '/', labelKey: 'nav.home', icon: 'dashboard', group: 'top' },
  // Counter: the daily work at the desk.
  { path: '/approvals', labelKey: 'nav.approvals', icon: 'approvals', feature: 'approvals', group: 'counter', roles: [SA, BM] },
  { path: '/loans', labelKey: 'nav.pledges', icon: 'pledges', group: 'counter', lookupFor: [AC, AU] },
  { path: '/part-payments', labelKey: 'nav.collections', icon: 'collections', group: 'counter', roles: [SA, BM, C] },
  { path: '/renewals', labelKey: 'nav.renew_close', icon: 'renew', group: 'counter', roles: [SA, BM, C] },
  { path: '/customers', labelKey: 'nav.customers', icon: 'customers', group: 'counter', lookupFor: [AC, AU] },
  // Gold & vault: where the pledged gold is.
  { path: '/vault', labelKey: 'nav.vault', icon: 'vault', feature: 'vault', group: 'vault', roles: [SA, BM, AP, AU] },
  { path: '/bank-loans', labelKey: 'nav.bank_repledge', icon: 'bank', optional: 'bankLoans', group: 'vault', roles: [SA, BM, AU] },
  { path: '/auctions', labelKey: 'nav.auctions', icon: 'auctions', optional: 'auctions', group: 'vault', roles: [SA, BM] },
  // Valuing gold is the appraiser's main job, so the rate is in their menu (owners use the top bar and Settings).
  { path: '/masters/rates', labelKey: 'nav.rates_schemes', icon: 'rates', group: 'vault', roles: [AP] },
  // Money: cash and money in or out that is not a pledge.
  { path: '/accounts', labelKey: 'nav.cash_close', icon: 'cash', group: 'money', roles: [SA, BM, C, AC] },
  { path: '/upi', labelKey: 'nav.upi', icon: 'upi', feature: 'upi', group: 'money', roles: [SA, BM, C] },
  { path: '/investments', labelKey: 'nav.investors', icon: 'investors', optional: 'investments', group: 'money', roles: [SA, BM, AC] },
  { path: '/pay-advances', labelKey: 'nav.staff_advances', icon: 'advances', group: 'money', roles: [SA, BM, AC] },
  // The auditor reads vendors and ledgers only, so finds them under Look-up.
  { path: '/vendors', labelKey: 'nav.vendors', icon: 'vendors', group: 'money', roles: [SA, BM, AC, AU], lookupFor: [AU] },
  // Reports: daily report first, then monthly and statutory books.
  { path: '/reports', labelKey: 'nav.reports_charts', icon: 'reports', group: 'reports', roles: [SA, BM, C, AC, AU] },
  { path: '/registers', labelKey: 'nav.registers', icon: 'registers', feature: 'registers', group: 'reports', roles: [SA, BM, AC, AU] },
  { path: '/gst', labelKey: 'nav.gst_tally', icon: 'gst', feature: 'gst', group: 'reports', roles: [SA, BM, AC] },
  { path: '/gl', labelKey: 'nav.gl', icon: 'ledger', optional: 'gl', group: 'reports', roles: [SA, BM, AC] },
  // Bottom: people, then everything else in one Settings page with its own tabs.
  // Opens the Users / Roles / Audit trail tabs.
  { path: '/settings/security/users', labelKey: 'nav.users_roles', icon: 'users', group: 'bottom', roles: [SA], activePrefixes: ['/settings/security', '/settings/users'] },
  {
    path: '/settings/organization',
    labelKey: 'nav.settings',
    icon: 'settings',
    group: 'bottom',
    roles: [SA, BM],
    pathFor: { BRANCH_MANAGER: '/settings/whatsapp' },
    activePrefixes: ['/settings', '/masters/rates'],
    inactivePaths: ['/settings/users', '/settings/security'],
  },
];

/** Headed groups in each role's order of use: what they do most comes first. */
export const GROUP_ORDER: Record<AppRole, NavGroup[]> = {
  SUPER_ADMIN: ['counter', 'vault', 'money', 'reports'],
  BRANCH_MANAGER: ['counter', 'vault', 'money', 'reports'],
  CASHIER: ['counter', 'money', 'reports'],
  APPRAISER: ['counter', 'vault'],
  ACCOUNTANT: ['money', 'reports', 'lookup'],
  AUDITOR: ['reports', 'vault', 'lookup'],
};

/** Groups a role rarely opens start folded (each person's own choice is remembered after that). */
export const GROUPS_FOLDED_BY_DEFAULT: Partial<Record<AppRole, NavGroup[]>> = {
  CASHIER: ['reports'],
  ACCOUNTANT: ['lookup'],
  AUDITOR: ['lookup'],
};

/** Who can start a new pledge (the menu's New pledge button and F2). */
export const CAN_PLEDGE: AppRole[] = [SA, BM, C, AP];

export const NAV_GROUPS: NavGroup[] = ['top', 'counter', 'vault', 'money', 'reports', 'lookup', 'bottom'];

/** The group an item sits in for this role. */
export function groupFor(m: AppModule, role: string | undefined): NavGroup {
  return role && m.lookupFor?.includes(role as AppRole) ? 'lookup' : m.group;
}

/** The page an item opens for this role. */
export function pathFor(m: AppModule, role: string | undefined): string {
  return (role && m.pathFor?.[role as AppRole]) || m.path;
}

/** Whether an item is the current page (Settings stays lit on every settings tab). */
export function isNavActive(m: AppModule, role: string | undefined, pathname: string): boolean {
  const own = pathFor(m, role);
  if (own === '/') return pathname === '/';
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (m.inactivePaths?.some(under)) return false;
  return under(own) || under(m.path) || !!m.activePrefixes?.some(under);
}

/** Headed groups for this role, in its order. */
export function groupsForRole(role: string | undefined): NavGroup[] {
  return GROUP_ORDER[role as AppRole] ?? GROUP_ORDER.SUPER_ADMIN;
}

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
