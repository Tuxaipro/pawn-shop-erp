import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

const links = [
  { to: '/renewals', labelKey: 'nav.list', end: true },
  { to: '/renewals/record', labelKey: 'nav.record', end: false },
] as const;

export function RenewalNav() {
  const { t } = useTranslation('renewal');

  return (
    <nav className="mb-8 flex flex-wrap gap-2 border-b border-zinc-100 pb-4">
      {links.map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          end={link.end}
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-10 items-center rounded-full px-3.5 text-sm font-semibold no-underline transition hover:no-underline',
              isActive
                ? 'bg-zinc-950 text-white'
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
