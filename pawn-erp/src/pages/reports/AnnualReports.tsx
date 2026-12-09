import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  yearEndApi,
  type AnnualTotals,
  type BalanceSheet,
  type BranchMonthly,
  type ProfitLoss,
  type ReportLine,
} from '../../api/reports';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Field, Select, Input } from '../../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import { formatDateIN } from '../../lib/formatDate';
import { formatWeightGrams } from '../../lib/formatNumber';
import { todayInIndia } from '../../lib/todayIndia';
import { count, downloadCsv, fyLabel, fyOptions, inr, plain } from './reportExport';

export type AnnualKind = 'profit-loss' | 'balance-sheet' | 'annual-pack' | 'branch-monthly';

/** Roles that may see the year-end and branch-wise reports (same as the API). */
export const ANNUAL_ROLES = new Set(['SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'AUDITOR']);

type Cell = string | number;

function pnlRows(t: TFunction, p: ProfitLoss): Cell[][] {
  return [
    [t('annual.section'), t('annual.item'), t('annual.amount')],
    ...p.income.map((l) => [t('annual.income'), t(`annual.lines.${l.key}`), plain(l.amount)]),
    [t('annual.income'), t('annual.total_income'), plain(p.totalIncome)],
    ...p.expenses.map((l) => [t('annual.expenses'), t(`annual.lines.${l.key}`), plain(l.amount)]),
    [t('annual.expenses'), t('annual.total_expenses'), plain(p.totalExpenses)],
    ['', t('annual.net_profit'), plain(p.netProfit)],
  ];
}

/** With opening capital entered for every branch, any gap left is unexplained. */
function differenceLabel(t: TFunction, b: BalanceSheet) {
  return b.openingEquityComplete ? t('annual.unexplained_difference') : t('annual.difference');
}

function bsRows(t: TFunction, b: BalanceSheet): Cell[][] {
  return [
    [t('annual.section'), t('annual.item'), t('annual.amount')],
    ...b.assets.map((l) => [t('annual.assets'), t(`annual.lines.${l.key}`), plain(l.amount)]),
    [t('annual.assets'), t('annual.total_assets'), plain(b.totalAssets)],
    ...b.liabilities.map((l) => [t('annual.liabilities'), t(`annual.lines.${l.key}`), plain(l.amount)]),
    [t('annual.liabilities'), t('annual.total_liabilities'), plain(b.totalLiabilities)],
    ...(b.balanced ? [] : [['', differenceLabel(t, b), plain(b.difference)]]),
    [t('annual.memo'), t('annual.lines.interest_receivable'), plain(b.memo.interestReceivable)],
    [t('annual.memo'), t('annual.lines.repledged_loans'), plain(b.memo.repledgedLoans)],
  ];
}

const TOTAL_KEYS: Array<{ key: keyof AnnualTotals; kind: 'money' | 'count' | 'weight' }> = [
  { key: 'loansGivenCount', kind: 'count' },
  { key: 'loansGivenAmount', kind: 'money' },
  { key: 'closedCount', kind: 'count' },
  { key: 'renewedCount', kind: 'count' },
  { key: 'auctionedCount', kind: 'count' },
  { key: 'interestEarned', kind: 'money' },
  { key: 'collections', kind: 'money' },
  { key: 'gstCollected', kind: 'money' },
  { key: 'closingLoanCount', kind: 'count' },
  { key: 'closingOutstanding', kind: 'money' },
  { key: 'closingGoldWeight', kind: 'weight' },
  { key: 'netProfit', kind: 'money' },
];

function showValue(kind: 'money' | 'count' | 'weight', v: number) {
  if (kind === 'money') return inr(v);
  if (kind === 'weight') return formatWeightGrams(v);
  return count(v);
}

function StatementTable({ title, lines, totalLabel, total }: { title: string; lines: ReportLine[]; totalLabel: string; total: number }) {
  const { t } = useTranslation('reports');
  return (
    <TableCard>
      <DataTable>
        <THead>
          <tr>
            <TH>{title}</TH>
            <TH className="text-right">{t('annual.amount')}</TH>
          </tr>
        </THead>
        <TBody>
          {lines.map((l) => (
            <tr key={l.key}>
              <TD>{t(`annual.lines.${l.key}`)}</TD>
              <TD className="text-right tabular-nums">{inr(l.amount)}</TD>
            </tr>
          ))}
          <tr className="font-bold">
            <TD>{totalLabel}</TD>
            <TD className="text-right tabular-nums">{inr(total)}</TD>
          </tr>
        </TBody>
      </DataTable>
    </TableCard>
  );
}

function PnlView({ p }: { p: ProfitLoss }) {
  const { t } = useTranslation('reports');
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <StatementTable title={t('annual.income')} lines={p.income} totalLabel={t('annual.total_income')} total={p.totalIncome} />
        <StatementTable title={t('annual.expenses')} lines={p.expenses} totalLabel={t('annual.total_expenses')} total={p.totalExpenses} />
      </div>
      <Card>
        <p className="m-0 text-lg font-bold text-ink">
          {p.netProfit >= 0 ? t('annual.net_profit') : t('annual.net_loss')}: {inr(Math.abs(p.netProfit))}
        </p>
        <p className="mt-2 text-sm text-ink-2">
          {t('annual.interest_breakup', {
            advance: inr(p.interestBreakup.advance),
            parts: inr(p.interestBreakup.partPayments),
            settlements: inr(p.interestBreakup.settlements),
            auctions: inr(p.interestBreakup.auctions),
          })}
        </p>
      </Card>
    </div>
  );
}

function BsView({ b }: { b: BalanceSheet }) {
  const { t } = useTranslation('reports');
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <StatementTable title={t('annual.assets')} lines={b.assets} totalLabel={t('annual.total_assets')} total={b.totalAssets} />
        <StatementTable
          title={t('annual.liabilities')}
          lines={b.liabilities}
          totalLabel={t('annual.total_liabilities')}
          total={b.totalLiabilities}
        />
      </div>
      <Card>
        {b.balanced ? (
          <p className="m-0 font-bold text-ink">{t('annual.balanced')}</p>
        ) : (
          <>
            <p className="m-0 font-bold text-ink">
              {differenceLabel(t, b)}: {inr(b.difference)}
            </p>
            <p className="mt-1 text-sm text-ink-2">
              {b.openingEquityComplete ? t('annual.unexplained_hint') : t('annual.opening_equity_hint')}
            </p>
          </>
        )}
        <p className="mt-3 text-sm font-semibold text-ink">{t('annual.memo')}</p>
        <ul className="m-0 mt-1 list-none p-0 text-sm text-ink-2">
          <li>
            {t('annual.lines.interest_receivable')}: {inr(b.memo.interestReceivable)}
          </li>
          <li>
            {t('annual.lines.repledged_loans')}: {inr(b.memo.repledgedLoans)}
          </li>
        </ul>
      </Card>
    </div>
  );
}

const BRANCH_COLS: Array<{ key: keyof BranchMonthly['totals']; kind: 'money' | 'count' | 'weight' }> = [
  { key: 'newLoanCount', kind: 'count' },
  { key: 'newLoanAmount', kind: 'money' },
  { key: 'closedCount', kind: 'count' },
  { key: 'renewedCount', kind: 'count' },
  { key: 'collections', kind: 'money' },
  { key: 'interestEarned', kind: 'money' },
  { key: 'outstanding', kind: 'money' },
  { key: 'overdueCount', kind: 'count' },
  { key: 'goldWeight', kind: 'weight' },
  { key: 'cashClosing', kind: 'money' },
];

function BranchMonthlyView({ d }: { d: BranchMonthly }) {
  const { t } = useTranslation('reports');
  return (
    <TableCard>
      <DataTable>
        <THead>
          <tr>
            <TH>{t('annual.branch')}</TH>
            {BRANCH_COLS.map((c) => (
              <TH key={c.key} className="text-right">
                {t(`annual.cols.${c.key}`)}
              </TH>
            ))}
          </tr>
        </THead>
        <TBody>
          {d.rows.map((r) => (
            <tr key={r.branchId}>
              <TD className="whitespace-nowrap">{r.branchName}</TD>
              {BRANCH_COLS.map((c) => (
                <TD key={c.key} className="whitespace-nowrap text-right tabular-nums">
                  {showValue(c.kind, r[c.key])}
                </TD>
              ))}
            </tr>
          ))}
          <tr className="font-bold">
            <TD>{t('annual.total')}</TD>
            {BRANCH_COLS.map((c) => (
              <TD key={c.key} className="whitespace-nowrap text-right tabular-nums">
                {showValue(c.kind, d.totals[c.key])}
              </TD>
            ))}
          </tr>
        </TBody>
      </DataTable>
    </TableCard>
  );
}

function branchCsv(t: TFunction, d: BranchMonthly): Cell[][] {
  const cell = (kind: string, v: number) => (kind === 'money' ? plain(v) : v);
  return [
    [t('annual.branch'), ...BRANCH_COLS.map((c) => t(`annual.cols.${c.key}`))],
    ...d.rows.map((r) => [r.branchName, ...BRANCH_COLS.map((c) => cell(c.kind, r[c.key]))]),
    [t('annual.total'), ...BRANCH_COLS.map((c) => cell(c.kind, d.totals[c.key]))],
  ];
}

/** Year-end reports (P&L, balance sheet, annual pack) and the branch-wise monthly report. */
export function AnnualReports({ kind }: { kind: AnnualKind }) {
  const { t } = useTranslation('reports');
  const { user } = useAuth();
  const { branchId, currentBranch } = useBranch();
  const today = todayInIndia();
  const years = fyOptions(today);
  const [fy, setFy] = useState(years[0]);
  const [month, setMonth] = useState(today.slice(0, 7));
  const isOwner = user?.role === 'SUPER_ADMIN';
  const [allBranches, setAllBranches] = useState(false);
  const all = isOwner && allBranches;

  const pnlQ = useQuery({
    queryKey: ['reports', 'year-end', 'pnl', branchId, fy, all],
    queryFn: () => yearEndApi.profitLoss(branchId, fy, all),
    enabled: kind === 'profit-loss',
  });
  const bsQ = useQuery({
    queryKey: ['reports', 'year-end', 'bs', branchId, fy, all],
    queryFn: () => yearEndApi.balanceSheet(branchId, fy, all),
    enabled: kind === 'balance-sheet',
  });
  const packQ = useQuery({
    queryKey: ['reports', 'year-end', 'pack', branchId, fy, all],
    queryFn: () => yearEndApi.annualPack(branchId, fy, all),
    enabled: kind === 'annual-pack',
  });
  const monthQ = useQuery({
    queryKey: ['reports', 'branch-monthly', branchId, month],
    queryFn: () => yearEndApi.branchMonthly(branchId, month),
    enabled: kind === 'branch-monthly' && /^\d{4}-\d{2}$/.test(month),
  });

  const pack = packQ.data;
  const q = kind === 'profit-loss' ? pnlQ : kind === 'balance-sheet' ? bsQ : kind === 'annual-pack' ? packQ : monthQ;
  const scopeName = all ? t('annual.all_branches') : currentBranch?.name ?? '';
  const fileTag = `${all ? 'all' : currentBranch?.code ?? branchId}`;

  const headerBits =
    kind === 'branch-monthly'
      ? monthQ.data
        ? [t('annual.period', { from: formatDateIN(monthQ.data.fromDate), to: formatDateIN(monthQ.data.toDate) }), isOwner ? t('annual.all_branches') : scopeName]
        : []
      : (() => {
          const h = kind === 'profit-loss' ? pnlQ.data : kind === 'balance-sheet' ? bsQ.data : pack;
          if (!h) return [];
          return [
            t('annual.fy_label', { fy: h.fy }),
            kind === 'profit-loss'
              ? t('annual.period', { from: formatDateIN(h.fromDate), to: formatDateIN(h.toDate) })
              : t('annual.as_at', { date: formatDateIN(h.asAt) }),
            scopeName,
          ];
        })();

  const exportMain = () => {
    if (kind === 'profit-loss' && pnlQ.data) downloadCsv(`profit-loss-${fyLabel(fy)}-${fileTag}.csv`, pnlRows(t, pnlQ.data));
    if (kind === 'balance-sheet' && bsQ.data) downloadCsv(`balance-sheet-${fyLabel(fy)}-${fileTag}.csv`, bsRows(t, bsQ.data));
    if (kind === 'branch-monthly' && monthQ.data) downloadCsv(`branch-monthly-${month}.csv`, branchCsv(t, monthQ.data));
  };

  return (
    <div>
      <Card className="no-print mb-4">
        <div className="flex flex-wrap items-end gap-3">
          {kind === 'branch-monthly' ? (
            <Field label={t('annual.month')}>
              <Input type="month" value={month} max={today.slice(0, 7)} onChange={(e) => setMonth(e.target.value)} />
            </Field>
          ) : (
            <Field label={t('annual.fy')}>
              <Select value={fy} onChange={(e) => setFy(Number(e.target.value))}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {fyLabel(y)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {isOwner && kind !== 'branch-monthly' && (
            <label className="flex min-h-10 items-center gap-2 text-sm font-semibold text-ink">
              <input type="checkbox" checked={allBranches} onChange={(e) => setAllBranches(e.target.checked)} />
              {t('annual.all_branches')}
            </label>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            {kind !== 'annual-pack' && (
              <Button variant="secondary" onClick={exportMain} disabled={!q.data}>
                {t('annual.download_csv')}
              </Button>
            )}
            <Button variant="dark" onClick={() => window.print()} disabled={!q.data}>
              {t('annual.print')}
            </Button>
          </div>
        </div>
      </Card>

      {headerBits.length > 0 && <p className="mb-3 text-sm font-semibold text-ink-2">{headerBits.filter(Boolean).join(' · ')}</p>}

      {q.isFetching ? (
        <p className="text-sm text-zinc-500">{t('annual.loading')}</p>
      ) : q.error ? (
        <Alert>{(q.error as Error).message || t('annual.error')}</Alert>
      ) : (
        <>
          {kind === 'profit-loss' && pnlQ.data && <PnlView p={pnlQ.data} />}
          {kind === 'balance-sheet' && bsQ.data && <BsView b={bsQ.data} />}
          {kind === 'branch-monthly' && monthQ.data && (monthQ.data.rows.length > 0 ? <BranchMonthlyView d={monthQ.data} /> : <p className="text-sm text-zinc-500">{t('annual.no_data')}</p>)}
          {kind === 'annual-pack' && pack && (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {TOTAL_KEYS.map((k) => (
                  <Card key={k.key}>
                    <p className="m-0 text-xs font-bold uppercase tracking-[.04em] text-ink-2">{t(`annual.totals.${k.key}`)}</p>
                    <p className="mt-2 text-xl font-semibold tabular-nums">{showValue(k.kind, pack.totals[k.key])}</p>
                  </Card>
                ))}
              </div>
              <div className="no-print flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  onClick={() =>
                    downloadCsv(`annual-totals-${fyLabel(fy)}-${fileTag}.csv`, [
                      [t('annual.item'), t('annual.value')],
                      ...TOTAL_KEYS.map((k) => [t(`annual.totals.${k.key}`), k.kind === 'money' ? plain(pack.totals[k.key]) : pack.totals[k.key]]),
                    ])
                  }
                >
                  {t('annual.csv_totals')}
                </Button>
                <Button variant="secondary" onClick={() => downloadCsv(`profit-loss-${fyLabel(fy)}-${fileTag}.csv`, pnlRows(t, pack.profitLoss))}>
                  {t('annual.csv_pnl')}
                </Button>
                <Button variant="secondary" onClick={() => downloadCsv(`balance-sheet-${fyLabel(fy)}-${fileTag}.csv`, bsRows(t, pack.balanceSheet))}>
                  {t('annual.csv_bs')}
                </Button>
              </div>
              <section>
                <h3 className="mb-3 text-base font-bold text-ink">{t('types.profit_loss')}</h3>
                <PnlView p={pack.profitLoss} />
              </section>
              <section className="break-before-page">
                <h3 className="mb-3 text-base font-bold text-ink">
                  {t('types.balance_sheet')} · {t('annual.as_at', { date: formatDateIN(pack.asAt) })}
                </h3>
                <BsView b={pack.balanceSheet} />
              </section>
            </div>
          )}
          {kind !== 'branch-monthly' && q.data && <p className="mt-4 text-xs text-ink-2">{t('annual.source_note')}</p>}
          {kind === 'branch-monthly' && monthQ.data && <p className="mt-4 text-xs text-ink-2">{t('annual.branch_note')}</p>}
        </>
      )}
    </div>
  );
}
