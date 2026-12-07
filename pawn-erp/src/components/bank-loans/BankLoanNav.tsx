import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

const links = [
  { to: '/bank-loans', labelKey: 'nav.batches', end: true },
  { to: '/bank-loans/deposits', labelKey: 'nav.list', end: false },
  { to: '/bank-loans/record', labelKey: 'nav.record', end: false },
] as const;

export function BankLoanNav() {
  const { t } = useTranslation('bankLoan');

  return (
    <nav className="mb-5 flex flex-wrap gap-2">
      {links.map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          end={link.end}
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
