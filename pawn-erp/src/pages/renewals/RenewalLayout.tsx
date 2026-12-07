import { Link, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../../components/PageHeader';

const btn =
  'inline-flex min-h-10 items-center gap-2 rounded-[10px] px-4 text-sm font-semibold no-underline hover:no-underline';

export function RenewalLayout() {
  const { t } = useTranslation('renewal');
  const { pathname } = useLocation();
  // The counter screens (renew, close & release) have their own header.
  if (/\/(record|close)$/.test(pathname)) return <Outlet />;

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <>
            <Link to="/renewals/record" className={`${btn} border border-navy bg-white text-ink hover:bg-page`}>
              {t('nav.record')} <kbd className="text-[11px] text-ink-2">F4</kbd>
            </Link>
            <Link to="/renewals/close" className={`${btn} bg-gold text-navy hover:bg-[#d9a838]`}>
              {t('close.title')} <kbd className="text-[11px]">F5</kbd>
            </Link>
          </>
        }
      />
      <Outlet />
    </div>
  );
}
