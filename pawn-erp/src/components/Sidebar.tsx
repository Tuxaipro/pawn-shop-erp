import { Link, NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { approvalsApi } from '../api/approvals';
import { upiApi } from '../api/upi';
import { useAuth } from '../context/AuthContext';
import { useModuleSettings } from '../context/ModuleSettingsContext';
import { useHelp } from '../context/HelpContext';
import { useBranch } from '../context/BranchContext';
import { settingsApi } from '../api/settings';
import { filterNavModules, NAV_GROUPS } from '../lib/appModules';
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
}: {
  to: string;
  label: string;
  icon?: string;
  collapsed: boolean;
  onNavigate?: () => void;
  badge?: number;
}) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      title={collapsed ? label : undefined}
      data-testid={to === '/masters' ? 'nav-masters' : to === '/' ? 'nav-dashboard' : undefined}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'relative flex min-h-9 items-center gap-3 rounded-[10px] px-2.5 py-2 text-sm no-underline hover:no-underline',
          collapsed && 'justify-center',
          isActive ? 'bg-navy-2 font-semibold text-white hover:text-white [&_svg]:text-gold' : 'text-[#E6EAF1] hover:bg-white/5 hover:text-white'
        )
      }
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

/** Navy sidebar from the redesign: shop and branch, four groups, help, collapse and the signed-in person. */
export function Sidebar({ collapsed, onToggle, onNavigate, className }: SidebarProps) {
  const { t } = useTranslation();
  const { t: th } = useTranslation('help');
  const { user, logout } = useAuth();
  const { openHelp } = useHelp();
  const { currentBranch } = useBranch();
  const { modules, logoUrl, hasFeature } = useModuleSettings();
  const { data: org } = useQuery({ queryKey: ['settings', 'organization'], queryFn: () => settingsApi.getOrganization() });
  const navModules = filterNavModules(modules, user?.role, (f) => hasFeature(f as never));
  const { data: approvalCount } = useQuery({
    queryKey: ['approvals', 'count'],
    queryFn: approvalsApi.count,
    refetchInterval: 60_000,
    enabled: !!user && hasFeature('approvals'),
  });
  const { data: upiCount } = useQuery({
    queryKey: ['upi', 'count'],
    queryFn: upiApi.count,
    refetchInterval: 60_000,
    enabled: !!user && hasFeature('upi'),
  });
  const shopName = org?.companyName || t('app_name');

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

      <nav aria-label={t('nav.main')} className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1 [scrollbar-width:thin]">
        {NAV_GROUPS.map((g) => {
          const items = navModules.filter((m) => m.group === g);
          if (!items.length) return null;
          return (
            <div key={g} className="flex flex-col gap-0.5">
              {!collapsed && <div className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-[.08em] text-[#9AA6BA]">{t(`nav_group.${g}`)}</div>}
              {items.map((m) => (
                <SidebarLink
                  key={m.path}
                  to={m.path}
                  label={t(m.labelKey)}
                  icon={m.icon}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                  badge={m.path === '/approvals' ? approvalCount?.pending : m.path === '/upi' ? upiCount?.submitted : undefined}
                />
              ))}
            </div>
          );
        })}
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
