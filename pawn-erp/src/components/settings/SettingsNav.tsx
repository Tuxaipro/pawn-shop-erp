import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/cn';

type Role = 'SUPER_ADMIN' | 'BRANCH_MANAGER';

/**
 * Settings tabs. Everything set up once (or rarely) lives here, so the left menu only has one
 * Settings link. A branch manager sees just the two they manage: gold rate and WhatsApp.
 */
const links: { to: string; labelKey: string; roles: Role[] }[] = [
  { to: '/settings/organization', labelKey: 'nav.organization', roles: ['SUPER_ADMIN'] },
  { to: '/settings/branches', labelKey: 'nav.branches', roles: ['SUPER_ADMIN'] },
  { to: '/masters/rates', labelKey: 'nav.rates', roles: ['SUPER_ADMIN', 'BRANCH_MANAGER'] },
  { to: '/settings/lending', labelKey: 'nav.lending', roles: ['SUPER_ADMIN'] },
  { to: '/settings/whatsapp', labelKey: 'nav.whatsapp', roles: ['SUPER_ADMIN', 'BRANCH_MANAGER'] },
  { to: '/settings/upi', labelKey: 'nav.upi', roles: ['SUPER_ADMIN'] },
  { to: '/settings/approvals', labelKey: 'nav.approvals', roles: ['SUPER_ADMIN'] },
  { to: '/settings/opening-capital', labelKey: 'nav.opening_capital', roles: ['SUPER_ADMIN'] },
  { to: '/settings/preferences', labelKey: 'nav.preferences', roles: ['SUPER_ADMIN'] },
  { to: '/settings/import', labelKey: 'nav.import', roles: ['SUPER_ADMIN'] },
  { to: '/settings/subscription', labelKey: 'nav.subscription', roles: ['SUPER_ADMIN'] },
];

export function SettingsNav() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const visible = links.filter((l) => user && l.roles.includes(user.role as Role));
  if (visible.length < 2) return null;

  return (
    <nav className="mb-6 flex flex-wrap gap-2" aria-label={t('nav.title')}>
      {visible.map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-10 items-center rounded-full px-3.5 text-sm font-semibold no-underline transition hover:no-underline',
              isActive
                ? 'bg-navy text-white'
                : 'border border-line-2 bg-white text-ink hover:border-navy'
            )
          }
        >
          {t(link.labelKey)}
        </NavLink>
      ))}
    </nav>
  );
}
