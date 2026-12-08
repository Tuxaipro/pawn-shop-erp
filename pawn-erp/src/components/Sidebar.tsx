import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { approvalsApi } from '../api/approvals';
import { upiApi } from '../api/upi';
import { useAuth } from '../context/AuthContext';
import { useModuleSettings } from '../context/ModuleSettingsContext';
import { useHelp } from '../context/HelpContext';
import { useBranch } from '../context/BranchContext';
import { settingsApi } from '../api/settings';
import {
  CAN_PLEDGE,
  filterNavModules,
  GROUPS_FOLDED_BY_DEFAULT,
  groupFor,
  groupsForRole,
  isNavActive,
  pathFor,
  type AppModule,
  type AppRole,
  type NavGroup,
} from '../lib/appModules';
import { cn } from '../lib/cn';

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
  className?: string;
}

/** Stroke icons from the redesign (24×24, 1.8 stroke, round caps). */
const ICONS: Record<string, string> = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  approvals: '<path d="M9 12l2 2 4-4"/><path d="M12 3l7 3v6c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6z"/>',
  pledges: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M9 14h6M9 18h4"/>',
  collections: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  renew: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  customers: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 11h6M20 8v6"/>',
  upi: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v7h-7"/>',
  vault: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M12 9V7M15 12h2"/>',
  bank: '<path d="M3 10h18L12 4zM5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>',
  auctions: '<path d="m14 13-7.5 7.5a2.1 2.1 0 0 1-3-3L11 10M16 16l6-6M8 8l6-6M9 7l8 8M21 11l-8-8"/>',
  cash: '<path d="M4 4h12a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2zM18 8h2v12"/><path d="M8 9h6M8 13h6"/>',
  reports: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  gst: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3"/>',
  rates: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  whatsapp: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  branches: '<path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  investors: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  advances: '<path d="M20 7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h15V7"/><circle cx="16" cy="14" r="1.5"/>',
  vendors: '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z"/><path d="M5 13v8h14v-8M10 21v-5h4v5"/>',
  registers: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  ledger: '<path d="M12 3v18M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M1 21a8 8 0 0 1 16 0"/><path d="M17 3.5a4 4 0 0 1 0 9M23 21a8 8 0 0 0-5-7.4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  collapse: '<path d="m11 17-5-5 5-5M18 17l-5-5 5-5"/>',
};

export function NavIcon({ name, className }: { name: string; className?: string }) {
  return (
    <svg
      className={cn('h-[18px] w-[18px] shrink-0', className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[name] ?? ICONS.dashboard }}
    />
  );
}

function SidebarLink({
  to,
  label,
  icon,
  collapsed,
  onNavigate,
  badge,
  active,
}: {
  to: string;
  label: string;
  icon?: string;
  collapsed: boolean;
  onNavigate?: () => void;
  badge?: number;
  active?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      data-testid={to === '/masters' ? 'nav-masters' : to === '/' ? 'nav-dashboard' : undefined}
      onClick={onNavigate}
      className={({ isActive: routeActive }) => {
        const isActive = active ?? routeActive;
        return cn(
          'relative flex min-h-9 items-center gap-3 rounded-[10px] px-2.5 py-2 text-sm no-underline hover:no-underline',
          collapsed && 'justify-center',
          isActive ? 'bg-navy-2 font-semibold text-white hover:text-white [&_svg]:text-gold' : 'text-[#E6EAF1] hover:bg-white/5 hover:text-white'
        );
      }}
    >
      {icon && <NavIcon name={icon} />}
      {!collapsed && <span className="truncate">{label}</span>}
      {!!badge && (
        <span
          className={cn(
            'rounded-full bg-gold px-1.5 text-xs font-bold leading-5 text-navy tabular-nums',
            collapsed ? 'absolute right-1 top-1' : 'ml-auto'
          )}
          data-testid="approvals-badge"
        >
          {badge}
        </span>
      )}
    </NavLink>
  );
}

const ROLE_KEY: Record<string, string> = {
  SUPER_ADMIN: 'roles.SUPER_ADMIN',
  BRANCH_MANAGER: 'roles.BRANCH_MANAGER',
  CASHIER: 'roles.CASHIER',
  APPRAISER: 'roles.APPRAISER',
  ACCOUNTANT: 'roles.ACCOUNTANT',
  AUDITOR: 'roles.AUDITOR',
};

/** Which groups are folded, remembered per person and role on this device. */
function useFoldedGroups(userId: number | undefined, role: string | undefined) {
  const key = `pawn_nav_folded_${userId ?? 0}_${role ?? ''}`;
  const read = () => {
    try {
      const saved = localStorage.getItem(key);
      if (saved) return new Set(JSON.parse(saved) as NavGroup[]);
    } catch {
      /* ignore a damaged value */
    }
    return new Set(GROUPS_FOLDED_BY_DEFAULT[role as AppRole] ?? []);
  };
  const [folded, setFolded] = useState<Set<NavGroup>>(read);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setFolded(read()), [key]);
  const toggle = (g: NavGroup) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      localStorage.setItem(key, JSON.stringify([...next]));
      return next;
    });
  return { folded, toggle };
}

/**
 * Navy left menu: shop and branch, New pledge, Home, the role's groups in its order of use
 * (folding), Users & roles and Settings, then help, collapse and the signed-in person.
 */
export function Sidebar({ collapsed, onToggle, onNavigate, className }: SidebarProps) {
  const { t } = useTranslation();
  const { t: th } = useTranslation('help');
  const { user, logout } = useAuth();
  const { openHelp } = useHelp();
  const { currentBranch } = useBranch();
  const { modules, logoUrl, hasFeature } = useModuleSettings();
  const { data: org } = useQuery({ queryKey: ['settings', 'organization'], queryFn: () => settingsApi.getOrganization() });
  const navModules = filterNavModules(modules, user?.role, (f) => hasFeature(f as never));
  const role = user?.role;
  const { pathname } = useLocation();
  const { folded, toggle } = useFoldedGroups(user?.id, role);
  const canPledge = !!role && CAN_PLEDGE.includes(role as AppRole);
  const inGroup = (g: NavGroup) => navModules.filter((m) => groupFor(m, role) === g);
  const { data: approvalCount } = useQuery({
    queryKey: ['approvals', 'count'],
    queryFn: approvalsApi.count,
    refetchInterval: 300_000, // live updates refresh it; slow poll is the fallback
    enabled: !!user && hasFeature('approvals'),
  });
  const { data: upiCount } = useQuery({
    queryKey: ['upi', 'count'],
    queryFn: upiApi.count,
    refetchInterval: 300_000,
    enabled: !!user && hasFeature('upi'),
  });
  const shopName = org?.companyName || t('app_name');
  const link = (m: AppModule) => (
    <SidebarLink
      key={m.path}
      to={pathFor(m, role)}
      label={t(m.labelKey)}
      icon={m.icon}
      collapsed={collapsed}
      onNavigate={onNavigate}
      active={isNavActive(m, role, pathname)}
      badge={m.path === '/approvals' ? approvalCount?.pending : m.path === '/upi' ? upiCount?.submitted : undefined}
    />
  );

  return (
    <aside
      className={cn(
        'flex h-full flex-col gap-4 bg-navy px-3 py-5 text-[#E6EAF1] transition-[width] duration-300',
        collapsed ? 'w-[72px]' : 'w-64',
        className
      )}
    >
      <NavLink
        to="/"
        onClick={onNavigate}
        className={cn('flex items-center gap-2.5 px-1.5 no-underline hover:no-underline', collapsed && 'justify-center px-0')}
        title={shopName}
      >
        {logoUrl ? (
          <img src={logoUrl} alt="" className="h-[34px] w-[34px] shrink-0 rounded-[10px] bg-white object-contain" />
        ) : (
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-gold font-display text-lg font-bold text-navy">
            {shopName.charAt(0).toUpperCase() || 'P'}
          </span>
        )}
        {!collapsed && (
          <span className="min-w-0">
            <span className="block truncate text-base font-bold text-white">{shopName}</span>
            <span className="block truncate text-xs text-[#C8D0DE]">{currentBranch?.name ?? ''}</span>
          </span>
        )}
      </NavLink>

      {canPledge && (
        <Link
          to="/loans/new"
          onClick={onNavigate}
          title={collapsed ? t('topbar.new_pledge') : undefined}
          data-testid="nav-new-pledge"
          className={cn(
            'flex min-h-8 items-center gap-2 rounded-lg bg-gold px-2.5 text-[13px] font-bold text-navy no-underline hover:bg-[#d9a838] hover:no-underline',
            collapsed && 'justify-center px-0'
          )}
        >
          <NavIcon name="plus" />
          {!collapsed && <span>{t('topbar.new_pledge')}</span>}
        </Link>
      )}

      <nav aria-label={t('nav.main')} className="-mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 [scrollbar-width:thin]">
        {inGroup('top').map(link)}
        {groupsForRole(role).map((g) => {
          const items = inGroup(g);
          if (!items.length) return null;
          // A folded group still opens when it holds the page you are on.
          const open = collapsed || !folded.has(g) || items.some((m) => isNavActive(m, role, pathname));
          return (
            <div key={g} className="flex flex-col gap-0.5" data-testid={`nav-group-${g}`}>
              {collapsed ? (
                <div className="mx-2 my-1 border-t border-navy-3" aria-hidden="true" />
              ) : (
                <button
                  type="button"
                  onClick={() => toggle(g)}
                  aria-expanded={open}
                  className="flex items-center justify-between rounded-md px-2.5 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-[.08em] text-[#9AA6BA] hover:text-white"
                >
                  {t(`nav_group.${g}`)}
                  <NavIcon name="chevron" className={cn('h-3.5 w-3.5 transition-transform', !open && '-rotate-90')} />
                </button>
              )}
              {open && items.map(link)}
            </div>
          );
        })}
        {inGroup('bottom').length > 0 && (
          <div className="mt-auto flex flex-col gap-0.5 border-t border-navy-3 pt-2">{inGroup('bottom').map(link)}</div>
        )}
      </nav>

      <div className="flex flex-col gap-0.5">
        <button
          type="button"
          data-testid="nav-support"
          title={collapsed ? th('panel_title') : undefined}
          onClick={() => {
            openHelp();
            onNavigate?.();
          }}
          className={cn('flex min-h-10 items-center gap-3 rounded-[10px] p-2.5 text-sm text-[#E6EAF1] hover:bg-white/5', collapsed && 'justify-center')}
        >
          <NavIcon name="help" />
          {!collapsed && <span>{th('support_menu')}</span>}
        </button>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className={cn('flex min-h-10 items-center gap-3 rounded-[10px] p-2.5 text-sm text-[#E6EAF1] hover:bg-white/5', collapsed && 'justify-center')}
          aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
        >
          <NavIcon name="collapse" className={cn('transition-transform', collapsed && 'rotate-180')} />
          {!collapsed && <span>{t('nav.collapse')}</span>}
        </button>
        <div className={cn('mt-2 flex items-center gap-2.5 border-t border-navy-3 px-2 pt-3', collapsed && 'justify-center px-0')}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-3 text-[13px] font-bold text-white">
            {user?.name?.charAt(0)?.toUpperCase() ?? 'U'}
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1 text-[13px] leading-tight">
              <span className="block truncate font-semibold text-white">{user?.name}</span>
              <span className="block truncate text-[#9AA6BA]">{user?.role ? t(ROLE_KEY[user.role] ?? user.role, { defaultValue: user.role }) : ''}</span>
              <span className="mt-0.5 flex gap-3">
                <Link to="/my-mpin" className="text-xs text-[#C8D0DE] hover:text-white">
                  {t('mpin.title')}
                </Link>
                <button type="button" onClick={logout} className="text-xs text-[#C8D0DE] hover:text-white">
                  {t('actions.logout')}
                </button>
              </span>
            </span>
          )}
        </div>
      </div>
    </aside>
  );
}
