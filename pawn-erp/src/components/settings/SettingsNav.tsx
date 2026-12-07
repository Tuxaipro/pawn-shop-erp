import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

const links = [
  { to: '/settings/organization', labelKey: 'nav.organization' },
  { to: '/settings/preferences', labelKey: 'nav.preferences' },
  { to: '/settings/lending', labelKey: 'nav.lending' },
  { to: '/settings/upi', labelKey: 'nav.upi' },
  { to: '/settings/approvals', labelKey: 'nav.approvals' },
  { to: '/settings/security/audit', labelKey: 'nav.security' },
] as const;

export function SettingsNav() {
  const { t } = useTranslation('settings');

  return (
    <nav className="mb-6 flex flex-wrap gap-2">
      {links.map((link) => (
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
