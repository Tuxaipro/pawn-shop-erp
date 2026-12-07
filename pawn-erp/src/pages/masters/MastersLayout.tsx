import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MasterNav } from '../../components/masters/MasterNav';
import { PageHeader } from '../../components/PageHeader';

export function MastersLayout() {
  const { t } = useTranslation('masters');
  const { pathname } = useLocation();
  // "Gold rate & schemes" is its own sidebar page in the redesign; item masters stay behind a link.
  if (pathname.startsWith('/masters/rates')) {
    return (
      <div>
        <PageHeader
          title={t('rates.page_title')}
          subtitle={t('rates.page_sub')}
          actions={
            <Link to="/masters/categories" className="text-sm font-semibold text-[#8A6100] hover:underline">
              {t('rates.item_masters')} →
            </Link>
          }
        />
        <Outlet />
      </div>
    );
  }

  return (
    <div>
      <PageHeader compact title={t('title')} subtitle={t('subtitle')} />
      <MasterNav />
      <Outlet />
    </div>
  );
}

export function MastersIndexRedirect() {
  return <Navigate to="/masters/categories" replace />;
}
