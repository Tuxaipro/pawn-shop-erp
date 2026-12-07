import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { cn } from '../lib/cn';

/* 18px stroke icons, as in the redesign's sidebar. */
const ICONS: Record<string, React.ReactNode> = {
  overview: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </>
  ),
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  crm: <path d="M3 4h18l-7 8v6l-4 2v-8z" />,
  clients: (
    <>
      <path d="M3 9h18l-1.5-5h-15z" />
      <path d="M4 9v11h16V9" />
      <path d="M9 20v-6h6v6" />
    </>
  ),
  plans: (
    <>
      <path d="m12 3 9 5-9 5-9-5z" />
      <path d="m3 13 9 5 9-5" />
    </>
  ),
  billing: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 10h18M7 15h4" />
    </>
  ),
  migrations: (
    <>
      <path d="M4 7h13l-3-3M20 17H7l3 3" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
  collapse: <path d="m11 17-5-5 5-5M18 17l-5-5 5-5" />,
  expand: <path d="m13 17 5-5-5-5M6 17l5-5-5-5" />,
  help: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" />
    </>
  ),
  logout: <path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10" />,
};

export function Icon({ name, className }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('shrink-0', className)}>
      {ICONS[name]}
    </svg>
  );
}

const NAV = [
  { group: 'Business', items: [
    { to: '/', label: 'Overview', icon: 'overview', perm: 'clients.read' },
    { to: '/crm', label: 'CRM & demos', icon: 'crm', perm: 'crm' },
    { to: '/clients', label: 'Clients', icon: 'clients', perm: 'clients.read' },
    { to: '/plans', label: 'Plans & features', icon: 'plans', perm: 'clients.read' },
  ] },
  { group: 'Money', items: [{ to: '/billing', label: 'Billing & gateways', icon: 'billing', perm: 'billing' }] },
  { group: 'Delivery', items: [{ to: '/migrations', label: 'Migrations', icon: 'migrations', perm: 'migrations' }] },
  { group: 'Team', items: [{ to: '/team', label: 'Admin users', icon: 'users', perm: 'clients.read' }] },
] as const;

const COLLAPSE_KEY = 'pawn_admin_nav_collapsed';

function initials(name?: string) {
  return (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
}

export function Shell() {
  const { user, signOut, can } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [q, setQ] = useState('');
  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !c;
    });
  };

  return (
    <div className="flex min-h-screen">
      <div className="shrink-0 bg-navy">
      <aside
        className={cn(
          'sticky top-0 flex h-screen flex-col gap-4 px-3 py-5 text-[#E6EAF1] transition-[width]',
          collapsed ? 'w-[72px]' : 'w-64'
        )}
      >
        <div className={cn('flex items-center gap-2.5 px-1.5', collapsed && 'justify-center px-0')}>
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-gold font-display text-lg font-bold text-navy">P</span>
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-base font-bold text-white">Pawn ERP Admin</div>
              <div className="text-xs text-[#C8D0DE]">Cyberzio · control plane</div>
            </div>
          )}
        </div>

        <nav aria-label="Main" className="flex flex-1 flex-col gap-4 overflow-y-auto">
          {NAV.map((g) => {
            const items = g.items.filter((i) => can(i.perm));
            if (!items.length) return null;
            return (
              <div key={g.group} className="flex flex-col gap-0.5">
                {!collapsed && <div className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-[.08em] text-[#9AA6BA]">{g.group}</div>}
                {items.map((i) => (
                  <NavLink
                    key={i.to}
                    to={i.to}
                    end={i.to === '/'}
                    title={collapsed ? i.label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'group flex min-h-10 items-center gap-3 rounded-[10px] p-2.5 text-sm no-underline hover:no-underline',
                        collapsed && 'justify-center',
                        isActive ? 'bg-navy-2 font-semibold text-white hover:text-white' : 'text-[#E6EAF1] hover:bg-white/5 hover:text-white'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon name={i.icon} className={isActive ? 'text-gold' : ''} />
                        {!collapsed && <span>{i.label}</span>}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>

        <NavLink
          to="/help"
          title="Help & guides"
          className={({ isActive }) => cn('flex min-h-10 items-center gap-3 rounded-[10px] p-2.5 text-sm text-[#E6EAF1] no-underline hover:bg-white/5 hover:no-underline', isActive && 'bg-white/10', collapsed && 'justify-center')}
        >
          <Icon name="help" />
          {!collapsed && 'Help & guides'}
        </NavLink>
        <div className="flex flex-col gap-2 border-t border-navy-3 pt-3">
          <NavLink to="/account" className={cn('flex items-center gap-2.5 rounded-[10px] p-1.5 no-underline hover:bg-white/5 hover:no-underline', collapsed && 'justify-center')} title="My account">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-3 text-xs font-bold text-white">{initials(user?.name)}</span>
            {!collapsed && (
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-white">{user?.name}</span>
                <span className="block text-xs capitalize text-[#9AA6BA]">{user?.role}</span>
              </span>
            )}
          </NavLink>
          {!user?.totpEnabled && !collapsed && (
            <NavLink to="/account" className="px-2.5 text-xs font-semibold text-gold hover:text-gold">
              Turn on 2-step sign-in
            </NavLink>
          )}
          <button type="button" onClick={signOut} title="Sign out" className={cn('flex min-h-10 items-center gap-3 rounded-[10px] p-2.5 text-sm text-[#E6EAF1] hover:bg-white/5', collapsed && 'justify-center')}>
            <Icon name="logout" />
            {!collapsed && 'Sign out'}
          </button>
          <button type="button" onClick={toggle} aria-expanded={!collapsed} className={cn('flex min-h-10 items-center gap-3 rounded-[10px] p-2.5 text-sm text-[#C8D0DE] hover:bg-white/5', collapsed && 'justify-center')}>
            <Icon name={collapsed ? 'expand' : 'collapse'} />
            {!collapsed && 'Collapse menu'}
          </button>
        </div>
      </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b border-line bg-white px-6 py-3">
          <form
            role="search"
            className="flex min-h-11 w-full max-w-md items-center gap-2 rounded-[10px] border border-line-2 bg-page px-3 text-ink-2"
            onSubmit={(e) => {
              e.preventDefault();
              navigate(`/clients${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
            }}
          >
            <Icon name="search" />
            <input
              aria-label="Search clients"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search shop, owner, mobile or GSTIN"
              className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-[#6B7589] focus:outline-none"
            />
          </form>
          <div className="ml-auto flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E3F2E9] px-2.5 py-1 text-xs font-bold text-[#1E5E38]">
              <span className="h-2 w-2 rounded-full bg-[#1E5E38]" />
              {import.meta.env.MODE === 'production' ? 'Production' : 'Development'}
            </span>
            {can('crm') && (
              <button type="button" onClick={() => navigate('/crm?add=1')} className="inline-flex min-h-11 items-center rounded-[10px] bg-gold px-4 text-sm font-bold text-navy hover:bg-[#d9a838]">
                + Add client
              </button>
            )}
          </div>
        </header>
        <main className="min-w-0 flex-1">
          <div className="mx-auto flex max-w-[1280px] flex-col gap-5 p-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

export function PageTitle({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="m-0 font-display text-[26px] leading-tight font-bold text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'alert' | 'good' }) {
  return (
    <div className="flex flex-col gap-1 rounded-[14px] border border-line bg-white px-[18px] py-4">
      <div className="text-[13px] font-semibold text-ink-2">{label}</div>
      <div className={cn('font-display text-2xl font-bold tabular-nums', tone === 'alert' ? 'text-alert' : 'text-ink')}>{value}</div>
      {hint && <div className={cn('text-xs', tone === 'alert' ? 'text-alert' : tone === 'good' ? 'text-[#1E5E38]' : 'text-ink-2')}>{hint}</div>}
    </div>
  );
}
