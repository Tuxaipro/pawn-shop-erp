import { todayInIndia } from '../../lib/todayIndia';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dashboardApi, reportsApi } from '../../api/modules';
import { MiniBars } from '../../components/charts/MiniBars';
import { cn } from '../../lib/cn';
import { useBranch } from '../../context/BranchContext';
import { useModuleSettings } from '../../context/ModuleSettingsContext';
import { PageHeader } from '../../components/PageHeader';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Input';
import { formatDateIN, formatDateTimeIN } from '../../lib/formatDate';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { ANNUAL_ROLES, AnnualReports, type AnnualKind } from './AnnualReports';

type ReportKey =
  | 'overdue'
  | 'loan-register'
  | 'daily-book'
  | 'collections'
  | 'renewals'
  | 'interest'
  | 'auctions'
  | 'bank-deposits'
  | 'pay-advance'
  | 'investment-ledger'
  | 'monthly-profit'
  | 'customer-growth'
  | AnnualKind;

const ANNUAL_KEYS = new Set<ReportKey>(['profit-loss', 'balance-sheet', 'annual-pack', 'branch-monthly']);

const REPORTS: {
  key: ReportKey;
  labelKey: string;
  categoryKey: 'daily' | 'monthly' | 'annual';
  module?: 'bankLoans' | 'auctions' | 'investments';
}[] = [
  { key: 'daily-book', labelKey: 'types.daily_book', categoryKey: 'daily' },
  { key: 'collections', labelKey: 'types.collections', categoryKey: 'daily' },
  { key: 'loan-register', labelKey: 'types.loan_register', categoryKey: 'daily' },
  { key: 'renewals', labelKey: 'types.renewals', categoryKey: 'daily' },
  { key: 'interest', labelKey: 'types.interest', categoryKey: 'daily' },
  { key: 'auctions', labelKey: 'types.auctions', categoryKey: 'daily', module: 'auctions' },
  { key: 'overdue', labelKey: 'types.overdue', categoryKey: 'monthly' },
  { key: 'monthly-profit', labelKey: 'types.monthly_profit', categoryKey: 'monthly' },
  { key: 'investment-ledger', labelKey: 'types.investment_ledger', categoryKey: 'monthly', module: 'investments' },
  { key: 'customer-growth', labelKey: 'types.customer_growth', categoryKey: 'monthly' },
  { key: 'bank-deposits', labelKey: 'types.bank_deposits', categoryKey: 'monthly', module: 'bankLoans' },
  { key: 'pay-advance', labelKey: 'types.pay_advance', categoryKey: 'monthly' },
  { key: 'branch-monthly', labelKey: 'types.branch_monthly', categoryKey: 'monthly' },
  { key: 'profit-loss', labelKey: 'types.profit_loss', categoryKey: 'annual' },
  { key: 'balance-sheet', labelKey: 'types.balance_sheet', categoryKey: 'annual' },
  { key: 'annual-pack', labelKey: 'types.annual_pack', categoryKey: 'annual' },
];

function formatMoney(value: number) {
  return `${value < 0 ? '-' : ''}₹${Math.abs(value).toLocaleString('en-IN')}`;
}

const DATE_TIME_KEYS = new Set(['dateTime', 'createdOn', 'updatedOn', 'timestamp']);

function formatReportCell(key: string, value: unknown): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'number' && key.toLowerCase().includes('amount')) {
    return formatMoney(value);
  }
  const str = String(value);
  if (DATE_TIME_KEYS.has(key) || key.endsWith('At')) {
    return formatDateTimeIN(str);
  }
  if (key.endsWith('Date') && /^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return formatDateIN(str);
  }
  return str;
}

export function ReportsPage() {
  const { t } = useTranslation('reports');
  const { branchId } = useBranch();
  const { isModuleEnabled } = useModuleSettings();
  const { user } = useAuth();
  const canSeeAnnual = ANNUAL_ROLES.has(user?.role ?? '');
  const today = todayInIndia();
  const monthStart = `${today.slice(0, 8)}01`;

  const visibleReports = useMemo(
    () =>
      REPORTS.filter((r) => (!r.module || isModuleEnabled(r.module)) && (canSeeAnnual || !ANNUAL_KEYS.has(r.key))),
    [isModuleEnabled, canSeeAnnual]
  );

  const [active, setActive] = useState<ReportKey>('daily-book');
  const [date, setDate] = useState(today);
  const [fromDate, setFromDate] = useState(monthStart);
  const [toDate, setToDate] = useState(today);

  useEffect(() => {
    if (!visibleReports.some((r) => r.key === active)) {
      setActive(visibleReports[0]?.key ?? 'daily-book');
    }
  }, [active, visibleReports]);

  const isAnnual = ANNUAL_KEYS.has(active);
  const { data, isFetching } = useQuery({
    enabled: !isAnnual,
    queryKey: ['reports', active, branchId, date, fromDate, toDate],
    queryFn: async () => {
      switch (active) {
        case 'overdue':
          return reportsApi.overdue(branchId);
        case 'loan-register':
          return reportsApi.loanRegister(branchId, fromDate, toDate);
        case 'daily-book':
          return reportsApi.dailyBook(date, branchId);
        case 'collections':
          return reportsApi.collections(branchId, fromDate, toDate);
        case 'renewals':
          return reportsApi.renewals(branchId, fromDate, toDate);
        case 'interest':
          return reportsApi.interest(branchId, fromDate, toDate);
        case 'auctions':
          return reportsApi.auctions(branchId, fromDate, toDate);
        case 'bank-deposits':
          return reportsApi.bankDeposits(branchId);
        case 'pay-advance':
          return reportsApi.payAdvance(branchId);
        case 'investment-ledger':
          return reportsApi.investmentLedger(branchId);
        case 'monthly-profit':
          return reportsApi.monthlyProfit(branchId);
        case 'customer-growth':
          return reportsApi.customerGrowth(branchId, fromDate, toDate);
        default:
          return null;
      }
    },
  });

  const report = data as Record<string, unknown> | undefined;
  const items = (report?.items as Array<Record<string, unknown>>) ?? (report?.ledger as Array<Record<string, unknown>>) ?? [];

  const { data: charts } = useQuery({
    queryKey: ['dashboard', 'charts', branchId],
    queryFn: () => dashboardApi.charts(branchId),
    staleTime: 60_000,
  });
  const lakh = (v: number) => (v / 1e5).toFixed(v >= 1e6 ? 0 : 1);
  const thousand = (v: number) => String(Math.round(v / 1000));
  const pick = (k: ReportKey) => {
    setActive(k);
    document.getElementById('report-output')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />

      <div className="no-print mb-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start" data-testid="report-charts">
        <div className="grid gap-5 sm:grid-cols-2">
          <Card>
            <h2 className="m-0 text-[17px] font-bold text-ink">{t('charts.new_loans')}</h2>
            {charts && <MiniBars label={t('charts.new_loans')} data={charts.newLoans.map((m) => ({ label: m.label, value: m.amount, tooltip: `${m.label}: ₹${Math.round(m.amount).toLocaleString('en-IN')} · ${m.count}` }))} format={lakh} />}
          </Card>
          <Card>
            <h2 className="m-0 text-[17px] font-bold text-ink">{t('charts.loan_status')}</h2>
            {charts && <MiniBars label={t('charts.loan_status')} highlight="none" data={charts.status.map((x) => ({ label: t(`charts.status_${x.key}`), value: x.count }))} />}
          </Card>
          <Card>
            <h2 className="m-0 text-[17px] font-bold text-ink">{t('charts.interest')}</h2>
            {charts && <MiniBars label={t('charts.interest')} data={charts.interest.map((m) => ({ label: m.label, value: m.amount, tooltip: `${m.label}: ₹${Math.round(m.amount).toLocaleString('en-IN')}` }))} format={thousand} />}
          </Card>
          <Card>
            <h2 className="m-0 text-[17px] font-bold text-ink">{t('charts.by_item')}</h2>
            {charts && <MiniBars label={t('charts.by_item')} highlight="none" data={charts.byItem.map((x) => ({ label: x.label, value: x.count }))} />}
          </Card>
        </div>
        <Card>
          <h2 className="m-0 mb-2 text-lg font-bold text-ink">{t('charts.reports')}</h2>
          <ul className="m-0 list-none p-0 text-sm">
            {visibleReports.map((r) => (
              <li key={r.key}>
                <button
                  type="button"
                  onClick={() => pick(r.key)}
                  className={cn('flex w-full justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-page', active === r.key && 'bg-page')}
                >
                  <span className="font-semibold text-ink">{t(r.labelKey)}</span>
                  <span className="text-right text-ink-2">{t(`categories.${r.categoryKey}`)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div id="report-output" className="mb-6 scroll-mt-20">
        <h2 className="mb-3 text-lg font-bold text-ink">{t(visibleReports.find((r) => r.key === active)?.labelKey ?? 'types.daily_book')}</h2>
        {isAnnual ? (
          <AnnualReports kind={active as AnnualKind} />
        ) : (
        <div>
          <Card className="mb-4">
            <div className="flex flex-wrap gap-3">
              {active === 'daily-book' && (
                <Field label="Date">
                  <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
              )}
              {active !== 'daily-book' && active !== 'overdue' && active !== 'monthly-profit' && (
                <>
                  <Field label="From">
                    <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                  </Field>
                  <Field label="To">
                    <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
                  </Field>
                </>
              )}
            </div>
          </Card>

          {isFetching ? (
            <p className="text-sm text-zinc-500">Loading…</p>
          ) : (
            <>
              <div className="mb-4 grid gap-4 sm:grid-cols-3">
                {report?.count != null && (
                  <Card><CardTitle>Count</CardTitle><p className="mt-2 text-xl font-semibold">{String(report.count)}</p></Card>
                )}
                {report?.totalOutstanding != null && (
                  <Card><CardTitle>Outstanding</CardTitle><p className="mt-2 text-xl font-semibold">{formatMoney(Number(report.totalOutstanding))}</p></Card>
                )}
                {report?.total != null && (
                  <Card><CardTitle>Total</CardTitle><p className="mt-2 text-xl font-semibold">{formatMoney(Number(report.total))}</p></Card>
                )}
                {report?.profit != null && (
                  <Card><CardTitle>Profit</CardTitle><p className="mt-2 text-xl font-semibold">{formatMoney(Number(report.profit))}</p></Card>
                )}
                {report?.totalPending != null && (
                  <Card><CardTitle>Pending</CardTitle><p className="mt-2 text-xl font-semibold">{formatMoney(Number(report.totalPending))}</p></Card>
                )}
                {report?.newCustomers != null && (
                  <Card><CardTitle>New customers</CardTitle><p className="mt-2 text-xl font-semibold">{String(report.newCustomers)}</p></Card>
                )}
                {report && (report.balance as { cashInHand?: number })?.cashInHand != null && (
                  <Card><CardTitle>Cash in hand</CardTitle><p className="mt-2 text-xl font-semibold">{formatMoney(Number((report.balance as { cashInHand: number }).cashInHand))}</p></Card>
                )}
              </div>

              {items.length > 0 ? (
                <TableCard>
                  <DataTable>
                    <THead>
                      <tr>
                        {Object.keys(items[0])
                          .filter((k) => !['id', 'metadata'].includes(k))
                          .slice(0, 8)
                          .map((k) => (
                            <TH key={k}>{t(`cols.${k}`, { defaultValue: k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()) })}</TH>
                          ))}
                      </tr>
                    </THead>
                    <TBody>
                      {items.map((row, i) => (
                        <tr key={String(row.id ?? i)}>
                          {Object.keys(items[0])
                            .filter((k) => !['id', 'metadata'].includes(k))
                            .slice(0, 8)
                            .map((k) => (
                              <TD key={k} className={k === 'dateTime' ? 'whitespace-nowrap' : undefined}>
                                {formatReportCell(k, row[k])}
                              </TD>
                            ))}
                        </tr>
                      ))}
                    </TBody>
                  </DataTable>
                </TableCard>
              ) : (
                <p className="text-sm text-zinc-500">No detail rows for this report.</p>
              )}
            </>
          )}
        </div>
        )}
      </div>
    </div>
  );
}
