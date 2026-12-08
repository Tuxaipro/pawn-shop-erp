import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { dashboardApi, type AttentionRow, type AttentionTab } from '../api/modules';
import { approvalsApi } from '../api/approvals';
import { LicenceReminder } from '../components/dashboard/LicenceReminder';
import { Card } from '../components/ui/Card';
import { Badge, type BadgeVariant } from '../components/ui/Badge';
import { NavIcon } from '../components/Sidebar';
import { RiskBadge, riskReasonText } from '../components/RiskBadge';
import { useAuth } from '../context/AuthContext';
import { useBranch } from '../context/BranchContext';
import { useModuleSettings } from '../context/ModuleSettingsContext';
import { cn } from '../lib/cn';
import { formatDateIN } from '../lib/formatDate';

type Role = 'SUPER_ADMIN' | 'BRANCH_MANAGER' | 'CASHIER' | 'APPRAISER' | 'ACCOUNTANT' | 'AUDITOR';

/** Which dashboard blocks each role sees (redesign "who sees what"). Auditors are read-only. */
const SHOW = {
  actions: ['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'APPRAISER'],
  work: ['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  cash: ['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'ACCOUNTANT'],
  vault: ['SUPER_ADMIN', 'BRANCH_MANAGER', 'APPRAISER', 'AUDITOR'],
  chart: ['SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'AUDITOR'],
  remind: ['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  rescore: ['SUPER_ADMIN', 'BRANCH_MANAGER'],
} satisfies Record<string, Role[]>;

const can = (role: string | undefined, block: keyof typeof SHOW) => !!role && (SHOW[block] as string[]).includes(role);

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const inrShort = (v: number) =>
  v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(2)} L` : inr(v);
const grams = (v: number) => `${v.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} g`;

function greetingKey() {
  // Indian time, regardless of the computer's clock zone.
  const h = new Date(Date.now() + 330 * 60_000).getUTCHours();
  return h < 12 ? 'greeting.morning' : h < 17 ? 'greeting.afternoon' : 'greeting.evening';
}

function QuickAction({ to, icon, title, hint, primary }: { to: string; icon: string; title: string; hint: string; primary?: boolean }) {
  return (
    <Link
      to={to}
      className={cn(
        'flex items-center gap-3.5 rounded-2xl border px-4 py-[18px] no-underline transition hover:no-underline',
        primary ? 'border-navy bg-navy text-white hover:bg-navy-2' : 'border-line bg-white text-ink hover:border-navy'
      )}
    >
      <span
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]',
          primary ? 'bg-gold text-navy' : 'bg-page text-ink'
        )}
      >
        <NavIcon name={icon} className="h-5 w-5" />
      </span>
      <span className="min-w-0">
        <span className="block text-base font-bold leading-tight">{title}</span>
        <span className={cn('block text-xs', primary ? 'text-[#C8D0DE]' : 'text-ink-2')}>{hint}</span>
      </span>
    </Link>
  );
}

function Kpi({ label, value, sub, children, tone }: { label: string; value: string; sub?: React.ReactNode; children?: React.ReactNode; tone?: 'red' }) {
  return (
    <Card className="px-[18px] py-4">
      <p className="text-[13px] font-semibold text-ink-2">{label}</p>
      <p className="mt-1.5 font-display text-[26px] font-bold leading-none tabular-nums text-ink">{value}</p>
      {children}
      {sub && <p className={cn('mt-2.5 text-xs', tone === 'red' ? 'font-semibold text-[#8F2D1F]' : 'text-ink-2')}>{sub}</p>}
    </Card>
  );
}

const TAB_PILL: Record<AttentionTab, BadgeVariant> = { due: 'amber', overdue: 'red', followup: 'red', auction: 'purple', bank: 'blue' };

function waLink(row: AttentionRow, text: string) {
  const digits = row.mobile.replace(/\D/g, '');
  const to = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

function AttentionCard({ branchId, role, hasWhatsapp }: { branchId: number; role?: string; hasWhatsapp: boolean }) {
  const { t } = useTranslation('common');
  const qc = useQueryClient();
  const [tab, setTab] = useState<AttentionTab>('due');
  const [note, setNote] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: ['dashboard', 'attention', branchId, tab],
    queryFn: () => dashboardApi.attention(branchId, tab),
    refetchInterval: 300_000, // live updates refresh it; slow poll is the fallback
  });
  const remind = useMutation({
    mutationFn: (body: { tab?: Exclude<AttentionTab, 'bank'>; loanId?: number }) => dashboardApi.remind(branchId, body),
    onSuccess: (r) => {
      setNote(t('dash.reminders_queued', { queued: r.queued, skipped: r.skipped }));
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (e) => setNote((e as Error).message),
  });
  const rescore = useMutation({
    mutationFn: () => dashboardApi.refreshRiskScores(branchId),
    onSuccess: (r) => {
      setNote(t('risk.refreshed', { scored: r.scored, flagged: r.flagged }));
      qc.invalidateQueries({ queryKey: ['dashboard', 'attention'] });
      qc.invalidateQueries({ queryKey: ['loans'] });
    },
    onError: (e) => setNote((e as Error).message),
  });
  const counts = data?.counts;
  const tabs: AttentionTab[] = ['due', 'overdue', 'followup', 'auction', 'bank'];
  const canRemind = can(role, 'remind') && tab !== 'bank';

  const status = (r: AttentionRow) =>
    tab === 'due'
      ? t('dash.status_due')
      : tab === 'overdue'
        ? t('dash.status_overdue', { count: r.daysOverdue })
        : tab === 'auction'
          ? t('dash.status_auction', { count: r.daysOverdue })
          : r.bankName ?? t('dash.status_bank');

  const action = (r: AttentionRow) =>
    tab === 'followup'
      ? { label: t('dash.act_view'), to: `/loans/${r.loanId}` }
      : tab === 'due' || tab === 'overdue'
      ? { label: t('dash.act_collect'), to: `/part-payments/record?loanId=${r.loanId}` }
      : tab === 'auction'
        ? { label: t('dash.act_notice'), to: `/auctions` }
        : { label: t('dash.act_view'), to: `/loans/${r.loanId}` };

  return (
    <Card className="p-0" data-testid="attention-card">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-[18px]">
        <h2 className="m-0 text-lg font-bold text-ink">{t('dash.attention_title')}</h2>
        {canRemind && (
          <button
            type="button"
            disabled={remind.isPending || !counts?.[tab] || !hasWhatsapp}
            title={!hasWhatsapp ? t('dash.whatsapp_not_in_plan') : undefined}
            onClick={() => remind.mutate({ tab: tab as Exclude<AttentionTab, 'bank'> })}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#8A6100] hover:underline disabled:opacity-50 disabled:no-underline"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 11.5a8.4 8.4 0 0 1-12.5 7.4L3 20.5l1.6-5.3A8.4 8.4 0 1 1 21 11.5z" />
            </svg>
            {t('dash.remind_all')}
          </button>
        )}
      </div>
      <div className="mt-3 flex gap-1 overflow-x-auto border-b border-line px-3" role="tablist">
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            data-testid={`attention-tab-${k}`}
            onClick={() => {
              setTab(k);
              setNote(null);
            }}
            className={cn(
              '-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold',
              tab === k ? 'border-[#C9952B] text-ink' : 'border-transparent text-ink-2 hover:text-ink'
            )}
          >
            {t(`dash.tab_${k}`)}
            <span
              className={cn(
                'rounded-full px-2 text-xs font-bold leading-5 tabular-nums',
                tab === k ? 'bg-navy text-white' : 'bg-page text-ink-2'
              )}
            >
              {counts?.[k] ?? '–'}
            </span>
          </button>
        ))}
      </div>
      {tab === 'followup' && (
        <div className="mx-5 mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2">
          <span>
            {t('risk.list_hint')}{' '}
            {data?.riskScoredOn ? t('risk.scored_on', { date: formatDateIN(data.riskScoredOn) }) : t('risk.not_scored')}
          </span>
          {can(role, 'rescore') && (
            <button
              type="button"
              data-testid="risk-refresh"
              disabled={rescore.isPending}
              onClick={() => rescore.mutate()}
              className="font-semibold text-[#8A6100] hover:underline disabled:opacity-50"
            >
              {rescore.isPending ? t('risk.refreshing') : t('risk.refresh')}
            </button>
          )}
        </div>
      )}
      {note && <p className="mx-5 mt-3 rounded-lg bg-page px-3 py-2 text-sm text-ink">{note}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
              <th className="px-5 py-2.5">{t('dash.col_receipt')}</th>
              <th className="px-3 py-2.5">{t('dash.col_customer')}</th>
              <th className="px-3 py-2.5 text-right">{t('dash.col_loan')}</th>
              <th className="px-3 py-2.5">{t('dash.col_status')}</th>
              <th className="px-5 py-2.5 text-right">{t('dash.col_action')}</th>
            </tr>
          </thead>
          <tbody>
            {data?.rows.map((r) => {
              const a = action(r);
              return (
                <tr key={r.loanId} className="border-b border-line last:border-0">
                  <td className="px-5 py-3 font-semibold tabular-nums">
                    <Link to={`/loans/${r.loanId}`} className="text-ink">
                      {r.invoiceNo}
                    </Link>
                  </td>
                  <td className="px-3 py-3">
                    <Link to={`/customers/${r.customerId}`} className="font-semibold text-ink">
                      {r.customerName}
                    </Link>
                    <span className="block text-xs text-ink-2">{r.mobile}</span>
                  </td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{inr(r.loanAmount)}</td>
                  <td className="px-3 py-3">
                    {tab === 'followup' ? (
                      <>
                        <RiskBadge score={r.riskScore} level={r.riskLevel} reasons={r.riskReasons} />
                        {r.riskReasons[0] && <span className="mt-1 block text-xs text-ink-2">{riskReasonText(t, r.riskReasons[0])}</span>}
                      </>
                    ) : (
                      <Badge variant={TAB_PILL[tab]}>{status(r)}</Badge>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {canRemind && r.mobile && (
                        <a
                          href={waLink(r, t('dash.wa_text', { name: r.customerName, receipt: r.invoiceNo, date: r.renewalDate }))}
                          target="_blank"
                          rel="noreferrer"
                          title={t('dash.remind_one')}
                          className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-line text-[#1E7A44] hover:border-navy"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M21 11.5a8.4 8.4 0 0 1-12.5 7.4L3 20.5l1.6-5.3A8.4 8.4 0 1 1 21 11.5z" />
                          </svg>
                        </a>
                      )}
                      {role !== 'AUDITOR' && (
                        <Link
                          to={a.to}
                          className="inline-flex min-h-9 items-center rounded-[10px] border border-navy px-3 text-[13px] font-semibold text-ink no-underline hover:bg-navy hover:text-white hover:no-underline"
                        >
                          {a.label}
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {data && data.rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-sm text-ink-2">
                  {t(`dash.empty_${tab}`)}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {!!counts?.[tab] && (
        <div className="border-t border-line px-5 py-3">
          <Link to={tab === 'bank' ? '/bank-loans' : `/loans?due=${tab}`} className="text-sm font-semibold text-[#8A6100] underline">
            {t(`dash.see_all_${tab}`, { count: counts[tab] })} →
          </Link>
        </div>
      )}
    </Card>
  );
}

function Row({ label, value, tone, strong }: { label: string; value: string; tone?: 'green' | 'red'; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-3 py-1 text-sm', strong && 'mt-1 border-t border-line pt-2.5 font-bold')}>
      <span className={strong ? 'text-ink' : 'text-ink-2'}>{label}</span>
      <span className={cn('tabular-nums', tone === 'green' && 'font-semibold text-[#1E7A44]', tone === 'red' && 'font-semibold text-[#B03A2E]')}>{value}</span>
    </div>
  );
}

function SevenDayChart({ data }: { data: { label: string; amount: number }[] }) {
  const { t } = useTranslation('common');
  const max = Math.max(1, ...data.map((d) => d.amount));
  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="m-0 text-[17px] font-bold text-ink">{t('dash.chart_title')}</h2>
        <span className="whitespace-nowrap text-xs text-ink-2">{t('dash.chart_unit')}</span>
      </div>
      <div className="mt-4 flex h-32 items-end gap-2" role="img" aria-label={t('dash.chart_title')}>
        {data.map((d, i) => {
          const today = i === data.length - 1;
          return (
            <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[11px] tabular-nums text-ink-2">{Math.round(d.amount / 1000)}</span>
              <div className={cn('w-full rounded-t-[4px]', today ? 'bg-[#C9952B]' : 'bg-[#B9C2D3]')} style={{ height: `${Math.max(4, (d.amount / max) * 80)}%` }} />
              <span className={cn('text-[11px]', today ? 'font-bold text-ink' : 'text-ink-2')}>{today ? t('dash.today') : t(`dash.day_${d.label}`, { defaultValue: d.label })}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ApprovalsWaiting() {
  const { t } = useTranslation(['common', 'approvals']);
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['approvals', 'list', 'pending-dash'], queryFn: () => approvalsApi.list({ status: 'pending' }) });
  const decide = useMutation({
    mutationFn: ({ id, d }: { id: number; d: 'approve' | 'reject' }) => approvalsApi.decide(id, d),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['approvals'] }),
  });
  const items = data?.items.slice(0, 3) ?? [];
  if (!items.length) return null;
  return (
    <Card className="p-0" data-testid="approvals-waiting">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
        <h2 className="m-0 flex items-center gap-2 text-lg font-bold text-ink">
          {t('dash.approvals_title')}
          <span className="rounded-full bg-gold px-2 text-xs font-bold leading-5 text-navy">{data?.pagination.total}</span>
        </h2>
        <span className="text-sm text-ink-2">{t('dash.approvals_hint')}</span>
      </div>
      {items.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
          <Badge variant="amber">{t(`approvals:types.${a.types[0]}`, { defaultValue: a.types[0] })}</Badge>
          <div className="min-w-0 flex-1">
            <p className="m-0 font-semibold text-ink">{a.summary}</p>
            <p className="m-0 text-xs text-ink-2">{a.requestedByName}</p>
          </div>
          <button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ id: a.id, d: 'reject' })} className="min-h-10 rounded-[10px] border border-navy px-4 text-sm font-semibold text-ink">
            {t('dash.reject')}
          </button>
          <Link to="/approvals" className="inline-flex min-h-10 items-center rounded-[10px] bg-navy px-4 text-sm font-semibold text-white no-underline hover:no-underline">
            {t('dash.review')}
          </Link>
        </div>
      ))}
    </Card>
  );
}

export function DashboardPage() {
  const { t } = useTranslation('common');
  const { user } = useAuth();
  const { branchId, branches, currentBranch } = useBranch();
  const { hasFeature } = useModuleSettings();
  const role = user?.role;
  const multiBranch = role === 'SUPER_ADMIN' && branches.length > 1;

  const { data: today } = useQuery({
    queryKey: ['dashboard', 'today', branchId],
    queryFn: () => dashboardApi.today(branchId),
    refetchInterval: 300_000,
  });
  const { data: summary } = useQuery({
    queryKey: ['dashboard', 'summary', branchId],
    queryFn: () => dashboardApi.summary(branchId),
    enabled: can(role, 'chart') || multiBranch,
    staleTime: 60_000,
  });

  const firstName = (user?.name ?? '').split(' ')[0];
  const dateLine = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());
  const openedAt = today?.dayOpenedAt
    ? new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(today.dayOpenedAt)).toLowerCase()
    : null;
  const d = today?.drawer;
  const limitPct = d && d.limit > 0 ? Math.min(100, Math.round((d.inHand / d.limit) * 100)) : null;
  const showRight = can(role, 'cash') || can(role, 'vault') || can(role, 'chart');
  const branchRows = summary?.branchPerformance ?? [];

  return (
    <div className="flex flex-col gap-5" data-testid="dashboard">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 font-display text-[28px] font-bold leading-tight text-ink">
            {t(greetingKey())}, {firstName}
          </h1>
          <p className="mt-1 text-[15px] text-ink-2">
            {dateLine}
            {currentBranch && ` · ${currentBranch.name}`}
            {openedAt && ` · ${t('dash.day_open_since', { time: openedAt })}`}
            {d?.isClosed && ` · ${t('dash.day_closed')}`}
          </p>
        </div>
        {role && (
          <span className="rounded-full bg-[#E9EDF3] px-3 py-1 text-xs font-semibold text-ink-2" data-testid="dash-role">
            {t(`roles.${role}`, { defaultValue: role })}
            {role === 'AUDITOR' && ` · ${t('dash.read_only')}`}
          </span>
        )}
      </div>

      {role === 'SUPER_ADMIN' && <LicenceReminder />}

      {can(role, 'actions') && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="quick-actions">
          <QuickAction primary to="/loans/new" icon="plus" title={t('dash.qa_new')} hint="F2" />
          {role !== 'APPRAISER' && (
            <>
              <QuickAction to="/part-payments/record" icon="collections" title={t('dash.qa_collect')} hint={`F3 · ${t('dash.qa_collect_hint')}`} />
              <QuickAction to="/renewals/record" icon="renew" title={t('dash.qa_renew')} hint="F4" />
              <QuickAction to="/renewals/close" icon="lock" title={t('dash.qa_close')} hint="F5" />
            </>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="kpis">
        {can(role, 'cash') && (
          <Kpi label={t('dash.kpi_cash')} value={d ? inr(d.inHand) : '–'} sub={limitPct != null && d ? t('dash.kpi_cash_limit', { pct: limitPct, limit: inr(d.limit) }) : undefined} tone={d?.overLimit ? 'red' : undefined}>
            {limitPct != null && (
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-page">
                <div className={cn('h-full rounded-full', d?.overLimit ? 'bg-[#B03A2E]' : 'bg-navy')} style={{ width: `${limitPct}%` }} />
              </div>
            )}
          </Kpi>
        )}
        <Kpi
          label={t('dash.kpi_loans_today')}
          value={today ? inr(today.loansToday.amount) : '–'}
          sub={today ? t('dash.kpi_loans_today_sub', { count: today.loansToday.count, weight: today.loansToday.goldWeight.toFixed(3) }) : undefined}
        />
        <Kpi
          label={t('dash.kpi_collected')}
          value={today ? inr(today.collectedToday.total) : '–'}
          sub={today ? t('dash.kpi_collected_sub', { interest: inr(today.collectedToday.interest), part: inr(today.collectedToday.partPayments) }) : undefined}
        />
        <Kpi
          label={t('dash.kpi_outstanding')}
          value={today ? inrShort(today.outstanding.amount) : '–'}
          sub={today ? t('dash.kpi_outstanding_sub', { count: today.outstanding.loans }) : undefined}
        />
      </div>

      {multiBranch && <ApprovalsWaiting />}

      {multiBranch && branchRows.length > 1 && (
        <Card className="p-0" data-testid="branches-today">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
            <h2 className="m-0 text-lg font-bold text-ink">{t('dash.branches_title')}</h2>
            <span className="text-sm text-ink-2">{t('dash.branches_hint')}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                  <th className="px-5 py-2.5">{t('dash.col_branch')}</th>
                  <th className="px-3 py-2.5 text-right">{t('dash.col_loans_today')}</th>
                  <th className="px-3 py-2.5 text-right">{t('dash.col_collected')}</th>
                  <th className="px-3 py-2.5 text-right">{t('dash.col_cash')}</th>
                  <th className="px-3 py-2.5 text-right">{t('dash.col_overdue')}</th>
                  <th className="px-5 py-2.5 text-right">{t('dash.col_outstanding')}</th>
                </tr>
              </thead>
              <tbody>
                {branchRows.map((b) => (
                  <tr key={b.branchId} className="border-b border-line last:border-0">
                    <td className="px-5 py-3 font-semibold">{b.branchName}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{b.loansToday}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{inr(b.interestToday)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{inr(b.cashInHand)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{b.overdueLoans}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{inrShort(b.outstanding)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className={cn('grid grid-cols-1 gap-5', showRight && can(role, 'work') && 'xl:grid-cols-[minmax(0,1fr)_300px]')}>
        {can(role, 'work') && (
          <div>
            <AttentionCard branchId={branchId} role={role} hasWhatsapp={hasFeature('whatsapp')} />
          </div>
        )}
        {showRight && (
          <div className={cn('grid gap-5', can(role, 'work') ? 'content-start' : 'sm:grid-cols-2 xl:grid-cols-3')}>
            {can(role, 'cash') && d && (
              <Card data-testid="cash-drawer">
                <h2 className="m-0 mb-2 text-lg font-bold text-ink">{t('dash.drawer_title')}</h2>
                <Row label={t('dash.drawer_opening')} value={inr(d.opening)} />
                <Row label={t('dash.drawer_received')} value={`+ ${inr(d.received)}`} tone="green" />
                <Row label={t('dash.drawer_paid')} value={`− ${inr(d.paidOut)}`} tone="red" />
                <Row label={t('dash.drawer_in_hand')} value={inr(d.inHand)} strong />
                {role !== 'AUDITOR' && (
                  <Link to="/accounts" className="mt-3 flex min-h-10 items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink no-underline hover:bg-navy hover:text-white hover:no-underline">
                    {d.isClosed ? t('dash.drawer_view') : t('dash.drawer_close')}
                  </Link>
                )}
              </Card>
            )}
            {can(role, 'vault') && today && (
              <Card data-testid="vault-bank">
                <h2 className="m-0 mb-3 text-lg font-bold text-ink">{t('dash.vault_title')}</h2>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-[#FBF3DF] p-3">
                    <p className="m-0 text-xs font-semibold text-[#6B4800]">{t('dash.vault_gold')}</p>
                    <p className="m-0 font-display text-lg font-bold tabular-nums text-ink">{grams(today.vault.goldWeight)}</p>
                    <p className="m-0 text-xs text-ink-2">{t('dash.packets', { count: today.vault.goldPackets })}</p>
                  </div>
                  <div className="rounded-xl bg-[#EEF1F5] p-3">
                    <p className="m-0 text-xs font-semibold text-ink-2">{t('dash.vault_silver')}</p>
                    <p className="m-0 font-display text-lg font-bold tabular-nums text-ink">{today.vault.silverWeight.toLocaleString('en-IN', { maximumFractionDigits: 0 })} g</p>
                    <p className="m-0 text-xs text-ink-2">{t('dash.packets', { count: today.vault.silverPackets })}</p>
                  </div>
                </div>
                <div className="mt-3 flex justify-between gap-3 border-t border-line pt-3 text-sm">
                  <span className="text-ink-2">{t('dash.vault_at_banks')}</span>
                  <span className="text-right font-bold tabular-nums">
                    {inrShort(today.vault.bankAmount)} · {t('dash.loans_n', { count: today.vault.bankLoans })}
                  </span>
                </div>
              </Card>
            )}
            {can(role, 'chart') && summary?.enterprise?.charts?.dailyCollections && <SevenDayChart data={summary.enterprise.charts.dailyCollections} />}
          </div>
        )}
      </div>
    </div>
  );
}

export default DashboardPage;
