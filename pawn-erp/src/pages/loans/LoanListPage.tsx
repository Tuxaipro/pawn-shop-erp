import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { loansApi, type LoanListItem } from '../../api/loans';
import { dashboardApi, type AttentionTab } from '../../api/modules';
import { api, withBranch } from '../../api/client';
import { useBranch } from '../../context/BranchContext';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../../components/PageHeader';
import { RiskBadge } from '../../components/RiskBadge';
import { Alert } from '../../components/ui/Alert';
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { formatDateIN } from '../../lib/formatDate';
import { todayInIndia } from '../../lib/todayIndia';
import { cn } from '../../lib/cn';

type Chip = 'open' | AttentionTab | 'closed';
const CHIPS: Chip[] = ['open', 'due', 'overdue', 'followup', 'auction', 'bank', 'closed'];
const PAGE = 20;

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

export function LoanListPage() {
  const { t } = useTranslation(['loan', 'common']);
  const { branchId } = useBranch();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const chip = (CHIPS.includes(params.get('due') as Chip) ? params.get('due') : params.get('status') === 'closed' ? 'closed' : 'open') as Chip;
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const today = todayInIndia();

  const query = {
    page,
    limit: PAGE,
    settlementStatus: chip === 'closed' ? 1 : 0,
    due: chip === 'open' || chip === 'closed' ? undefined : chip,
    search: search || undefined,
  };
  const { data, isLoading, error } = useQuery({
    queryKey: ['loans', branchId, query],
    queryFn: () => loansApi.list(branchId, query),
  });
  const { data: counts } = useQuery({
    queryKey: ['dashboard', 'attention', branchId, 'due'],
    queryFn: () => dashboardApi.attention(branchId, 'due'),
    staleTime: 30_000,
  });
  const { data: today$ } = useQuery({ queryKey: ['dashboard', 'today', branchId], queryFn: () => dashboardApi.today(branchId), staleTime: 30_000 });

  const setChip = (c: Chip) => {
    setPage(1);
    const next = new URLSearchParams();
    if (c === 'closed') next.set('status', 'closed');
    else if (c !== 'open') next.set('due', c);
    setParams(next, { replace: true });
  };

  const chipCount = (c: Chip) => (c === 'open' ? today$?.outstanding.loans : c === 'closed' ? undefined : counts?.counts[c]);

  const status = (l: LoanListItem): { label: string; variant: BadgeVariant } => {
    if (l.settlementStatus === 1) return { label: t('settlement.closed'), variant: 'grey' };
    if (l.atBank) return { label: t('list.at_bank', { bank: l.atBank }), variant: 'blue' };
    if (l.auctionStatus) return { label: t('list.notice_sent'), variant: 'purple' };
    const d = daysBetween(l.renewalDate, today);
    if (d === 0) return { label: t('list.due_today'), variant: 'amber' };
    if (d > 0) return { label: t('list.days_overdue', { count: d }), variant: d > 90 ? 'purple' : 'red' };
    if (d >= -7) return { label: t('list.due_in', { count: -d }), variant: 'amber' };
    return { label: t('settlement.open'), variant: 'grey' };
  };

  const exportXlsx = () => {
    const q = new URLSearchParams({ settlementStatus: String(query.settlementStatus) });
    if (query.due) q.set('due', query.due);
    if (query.search) q.set('search', query.search);
    void api.download(withBranch(`/loans/export.xlsx?${q}`, branchId), `pledges-${chip}-${today}.xlsx`);
  };

  const total = data?.pagination.total ?? 0;
  const from = total ? (page - 1) * PAGE + 1 : 0;
  const to = Math.min(total, page * PAGE);
  const canPledge = user && ['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'APPRAISER'].includes(user.role);

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={today$ ? t('list.subtitle', { count: today$.outstanding.loans, amount: inr(today$.outstanding.amount) }) : t('subtitle')}
        actions={
          <>
            <Button variant="secondary" onClick={exportXlsx} data-testid="export-pledges">
              {t('list.export')}
            </Button>
            {canPledge && (
              <Link to="/loans/new" className="no-underline hover:no-underline">
                <Button className="bg-gold text-navy hover:bg-[#d9a93c]">+ {t('common:actions.new_loan')}</Button>
              </Link>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2" role="tablist" data-testid="pledge-chips">
        {CHIPS.map((c) => {
          const n = chipCount(c);
          return (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={chip === c}
              data-testid={`chip-${c}`}
              onClick={() => setChip(c)}
              className={cn(
                'min-h-10 rounded-full border px-3.5 text-sm font-semibold',
                chip === c ? 'border-navy bg-navy text-white' : 'border-line-2 bg-white text-ink hover:border-navy'
              )}
            >
              {t(`list.chip_${c}`)}
              {n != null && ` · ${n}`}
            </button>
          );
        })}
        <Input
          placeholder={t('search_customer')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="ml-auto sm:w-56"
        />
      </div>

      {error && <Alert>{(error as Error).message}</Alert>}

      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="pledges-table">
            <thead>
              <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                <th className="px-5 py-3">{t('columns.receipt')}</th>
                <th className="px-3 py-3">{t('list.col_date')}</th>
                <th className="px-3 py-3">{t('columns.customer')}</th>
                <th className="px-3 py-3">{t('list.col_items')}</th>
                <th className="px-3 py-3 text-right">{t('list.col_loan')}</th>
                <th className="px-3 py-3 text-right">{t('list.col_interest_due')}</th>
                <th className="px-3 py-3">{t('list.col_renew_by')}</th>
                <th className="px-3 py-3">{t('common:risk.column')}</th>
                <th className="px-5 py-3">{t('columns.status')}</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-ink-2">
                    {t('loading')}
                  </td>
                </tr>
              )}
              {data?.items.map((l) => {
                const s = status(l);
                const w = l.netWeightGold || l.netWeightSilver;
                return (
                  <tr key={l.id} className="border-b border-line last:border-0 hover:bg-page">
                    <td className="px-5 py-3 tabular-nums">
                      <Link to={`/loans/${l.id}`} className="font-semibold text-[#8A6100] underline">
                        {l.invoiceNo}
                      </Link>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">{formatDateIN(l.loanDate)}</td>
                    <td className="px-3 py-3">
                      <Link to={`/customers/${l.customer.id}`} className="text-ink no-underline hover:underline">
                        {l.customer.name}
                      </Link>
                    </td>
                    <td className="px-3 py-3">
                      {l.itemsSummary || l.commodityTypeLabel} · {w.toFixed(3)} g
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{inr(l.loanAmount)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{l.settlementStatus === 0 ? inr(l.interestDue ?? 0) : '—'}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{formatDateIN(l.renewalDate)}</td>
                    <td className="px-3 py-3">
                      {l.settlementStatus === 0 ? <RiskBadge score={l.riskScore} level={l.riskLevel} reasons={l.riskReasons} /> : null}
                    </td>
                    <td className="px-5 py-3">
                      <Badge variant={s.variant}>{s.label}</Badge>
                    </td>
                  </tr>
                );
              })}
              {data && data.items.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-5 py-10 text-center text-ink-2">
                    {t('list.empty')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
          <span className="text-sm text-ink-2">{t('list.showing', { from, to, total })}</span>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              {t('list.previous')}
            </Button>
            <Button variant="secondary" disabled={to >= total} onClick={() => setPage((p) => p + 1)}>
              {t('list.next')}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
