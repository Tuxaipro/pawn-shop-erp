import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SettingsNav } from '../../components/settings/SettingsNav';
import { PageHeader } from '../../components/PageHeader';

/**
 * Users & roles has its own left-menu entry, so its pages (users, roles, audit trail) show their
 * own title and tabs instead of the Settings tabs. Every other settings page shares the tabs.
 */
const PEOPLE = { title: 'page.users_title', subtitle: 'page.users_sub' };
const isPeoplePage = (path: string) => path === '/settings/users' || path.startsWith('/settings/security');

export function SettingsLayout() {
  const { t } = useTranslation('settings');
  const { pathname } = useLocation();
  if (isPeoplePage(pathname.replace(/\/$/, ''))) {
    return (
      <div>
        <PageHeader title={t(PEOPLE.title)} subtitle={t(PEOPLE.subtitle)} />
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
