import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SettingsNav } from '../../components/settings/SettingsNav';
import { PageHeader } from '../../components/PageHeader';

/** Setup items the redesign gives their own sidebar entry and page (no tab strip). */
const STANDALONE: Record<string, { title: string; subtitle: string }> = {
  '/settings/branches': { title: 'page.branches_title', subtitle: 'page.branches_sub' },
  '/settings/whatsapp': { title: 'page.whatsapp_title', subtitle: 'page.whatsapp_sub' },
  '/settings/users': { title: 'page.users_title', subtitle: 'page.users_sub' },
  '/settings/import': { title: 'page.import_title', subtitle: 'page.import_sub' },
  '/settings/subscription': { title: 'page.subscription_title', subtitle: 'page.subscription_sub' },
};

export function SettingsLayout() {
  const { t } = useTranslation('settings');
  const { pathname } = useLocation();
  const standalone = STANDALONE[pathname.replace(/\/$/, '')];

  if (standalone) {
    return (
      <div>
        <PageHeader title={t(standalone.title)} subtitle={t(standalone.subtitle)} />
        <Outlet />
      </div>
    );
  }
  return (
    <div>
      <PageHeader title={t('page.shop_title')} subtitle={t('page.shop_sub')} />
      <SettingsNav />
      <Outlet />
    </div>
  );
}

export function SettingsIndexRedirect() {
  return <Navigate to="/settings/organization" replace />;
}
