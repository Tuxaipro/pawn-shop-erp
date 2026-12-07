import { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { APPROVAL_EVENT, type ApprovalPendingError } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useModuleSettings } from '../context/ModuleSettingsContext';
import { Link } from 'react-router-dom';
import { HelpProvider } from '../context/HelpContext';
import { cn } from '../lib/cn';
import { HelpPanel } from './help/HelpPanel';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

const STORAGE_KEY = 'pawn-erp-sidebar-collapsed';

/** Any action answered with "sent for approval": tell the user and open Approvals. */
function useApprovalNotice() {
  const { t } = useTranslation('approvals');
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  useEffect(() => {
    const onRequested = (e: Event) => {
      const err = (e as CustomEvent<ApprovalPendingError>).detail;
      toast(t('sent', { id: err.approvalRequestId }), 'success');
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
      navigate('/approvals');
    };
    window.addEventListener(APPROVAL_EVENT, onRequested);
    return () => window.removeEventListener(APPROVAL_EVENT, onRequested);
  }, [t, toast, navigate, queryClient]);
}

/** Read-only shop (subscription overdue) or a logged Cyberzio support session. */
function AccountBanners() {
  const { t } = useTranslation('subscription');
  const { entitlements } = useModuleSettings();
  if (!entitlements) return null;
  return (
    <>
      {entitlements.support && (
        <div className="bg-[#FBF3DF] px-4 py-2 text-center text-sm font-semibold text-[#6B4800]" role="status">
          {t('support_banner', { name: entitlements.support })}
        </div>
      )}
      {entitlements.readOnly && (
        <div className="bg-[#FBE4DF] px-4 py-2 text-center text-sm font-semibold text-[#8F2D1F]" role="status">
          {t('read_only_banner')} <Link to="/settings/subscription">{t('read_only_link')}</Link>
        </div>
      )}
    </>
  );
}

export function Layout() {

  useApprovalNotice();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, String(collapsed));
    } catch {
      /* ignore */
    }
  }, [collapsed]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  const closeMobile = () => setMobileOpen(false);

  return (
    <HelpProvider>
    <div className="flex min-h-screen bg-page">
      <div className="no-print hidden shrink-0 bg-navy lg:block">
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} className="sticky top-0 h-screen" />
      </div>

      {mobileOpen && (
        <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 bg-navy/40 lg:hidden" onClick={closeMobile} />
      )}
      <Sidebar
        collapsed={false}
        onToggle={() => setCollapsed((c) => !c)}
        onNavigate={closeMobile}
        className={cn(
          'no-print fixed inset-y-0 left-0 z-50 h-screen shadow-xl transition-transform duration-300 lg:hidden',
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenMenu={() => setMobileOpen(true)} />
        <AccountBanners />
        <main className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
      <HelpPanel />
    </div>
    </HelpProvider>
  );
}
