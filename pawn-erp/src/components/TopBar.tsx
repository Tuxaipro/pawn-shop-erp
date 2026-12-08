import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ratesApi } from '../api/masters';
import { useAuth } from '../context/AuthContext';
import { useBranch } from '../context/BranchContext';
import { BranchSelector } from './BranchSelector';
import { LanguageSwitcher } from './LanguageSwitcher';

import { CAN_PLEDGE, type AppRole } from '../lib/appModules';
import { usePwa } from '../lib/pwa';

/** Shown only when the browser offers to install the app (beforeinstallprompt). */
function InstallAppButton() {
  const { t } = useTranslation('pwa');
  const { canInstall, install } = usePwa();
  if (!canInstall) return null;
  return (
    <button
      type="button"
      onClick={() => void install()}
      title={t('install_hint')}
      className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border-[1.5px] border-navy bg-white px-3 text-sm font-bold text-navy hover:bg-page"
    >
      <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" />
      </svg>
      {t('install')}
    </button>
  );
}

/** Header from the redesign: search (/), today's rate, branch, language and New pledge (F2). */
export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { branchId } = useBranch();
  const [q, setQ] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const { data: today } = useQuery({ queryKey: ['rates', 'today', branchId], queryFn: () => ratesApi.today(branchId), staleTime: 60_000 });
  const canPledge = !!user && CAN_PLEDGE.includes(user.role as AppRole);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === 'F2' && canPledge) {
        e.preventDefault();
        navigate('/loans/new');
      } else if (e.key === 'F3') {
        e.preventDefault();
        navigate('/part-payments/record');
      } else if (e.key === 'F4') {
        e.preventDefault();
        navigate('/renewals/record');
      } else if (e.key === 'F5') {
        // F5 opens close & release instead of reloading the page.
        e.preventDefault();
        navigate('/renewals/close');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, canPledge]);

  const kdm = today?.rates.find((r) => r.purityId === 1)?.ratePerGram;

  return (
    <header className="no-print sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b border-line bg-white px-4 py-3 lg:px-6">
      <button type="button" onClick={onOpenMenu} className="rounded-[10px] p-2 text-ink hover:bg-page lg:hidden" aria-label={t('nav.open_menu')}>
        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      <form
        role="search"
        className="flex min-h-10 min-w-0 flex-[1_1_320px] items-center gap-2.5 rounded-[10px] border border-line-2 bg-page px-3"
        onSubmit={(e) => {
          e.preventDefault();
          const v = q.trim();
          if (!v) return;
          navigate(/^\d{1,12}$/.test(v) ? `/loans?search=${encodeURIComponent(v)}` : `/customers?search=${encodeURIComponent(v)}`);
        }}
      >
        <svg className="h-[18px] w-[18px] shrink-0 text-ink-2" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path strokeLinecap="round" d="m20 20-3.5-3.5" />
        </svg>
        <input
          ref={search}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={t('topbar.search')}
          placeholder={t('topbar.search_placeholder')}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-[#6B7589] focus:outline-none"
        />
        <kbd className="rounded-md border border-line-2 bg-white px-1.5 py-0.5 text-xs text-[#5B6577]">/</kbd>
      </form>
      {today?.goldRateMissing ? (
        <Link
          to="/masters/rates"
          className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[#E8CF8E] bg-[#FBF3DF] px-3 text-[13px] font-semibold text-ink no-underline hover:no-underline"
        >
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#B7791F]" />
          {t('topbar.rate_missing')}
        </Link>
      ) : kdm ? (
        <Link to="/masters/rates" className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line bg-page px-3 text-[13px] font-semibold text-ink no-underline hover:no-underline">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#1E5E38]" />
          {t('topbar.rate_today', { rate: `₹${Number(kdm).toLocaleString('en-IN')}` })}
        </Link>
      ) : null}
      <BranchSelector />
      <LanguageSwitcher />
      <InstallAppButton />
      {canPledge && (
        <Link
          to="/loans/new"
          className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-gold px-3.5 text-sm font-bold text-navy no-underline hover:bg-[#d9a838] hover:no-underline"
        >
          <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" d="M12 5v14M5 12h14" />
          </svg>
          {t('topbar.new_pledge')}
          <kbd className="rounded-[5px] bg-[#F3DDA6] px-1.5 text-[11px] font-semibold">F2</kbd>
        </Link>
      )}
    </header>
  );
}
