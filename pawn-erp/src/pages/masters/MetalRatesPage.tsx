import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { mastersApi, ratesApi } from '../../api/masters';
import { settingsApi } from '../../api/settings';
import { loansApi } from '../../api/loans';
import { Link } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { cn } from '../../lib/cn';
import { localizedName } from '../../lib/localizedName';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { addDays, todayInIndia } from '../../lib/todayIndia';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/Input';

const CAN_EDIT = new Set(['SUPER_ADMIN', 'BRANCH_MANAGER', 'APPRAISER']);

/** Small line of the last 30 days' rate for one purity. */
function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const w = 140;
  const h = 28;
  const d = points
    .map((p, i) => {
      const x = (i / (points.length - 1)) * w;
      const y = max === min ? h / 2 : h - ((p - min) / (max - min)) * (h - 6) - 3;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-hidden className="text-[#C9952B]">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
}

export function MetalRatesPage() {
  const { t, i18n } = useTranslation('masters');
  const { branchId, currentBranch } = useBranch();
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const today = todayInIndia();
  const [date, setDate] = useState(today);
  const [scope, setScope] = useState<'all' | 'branch'>('all');
  const [values, setValues] = useState<Record<number, string>>({});
  const [error, setError] = useState('');
  const canEdit = !!user && CAN_EDIT.has(user.role);
  const canManage = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_MANAGER';
  const { data: lending } = useQuery({ queryKey: ['settings', 'lending'], queryFn: () => settingsApi.getLending() });
  const { data: formOptions } = useQuery({ queryKey: ['loans', 'form-options'], queryFn: () => loansApi.formOptions() });
  const { data: slabs = [] } = useQuery({
    queryKey: ['interest-slabs', branchId, formOptions?.commodityTypes.map((c) => c.id).join(',')],
    queryFn: async () => (await Promise.all((formOptions?.commodityTypes ?? []).map((c) => mastersApi.interestDeclarations.list(branchId, c.id)))).flat(),
    enabled: !!formOptions,
  });
  /** Item type (Gold, Silver) in the UI language, from the item masters. */
  const commodityName = (id: number, fallback: string) => {
    const c = formOptions?.commodityTypes.find((x) => x.id === id);
    return c ? localizedName(c, i18n.language) : fallback;
  };

  const { data: day } = useQuery({
    queryKey: ['rates', branchId, date],
    queryFn: () => ratesApi.forDate(branchId, date),
  });

  const from = addDays(today, -29);
  const { data: history = [] } = useQuery({
    queryKey: ['rates', 'history', branchId, from, today],
    queryFn: () => ratesApi.history(branchId, from, today),
  });

  useEffect(() => {
    if (!day) return;
    const next: Record<number, string> = {};
    for (const r of day.rates) next[r.purityId] = r.ratePerGram != null ? String(r.ratePerGram) : '';
    setValues(next);
  }, [day]);

  const save = useMutation({
    mutationFn: () =>
      ratesApi.save({
        effectiveDate: date,
        branchId: scope === 'branch' ? branchId : null,
        rates: Object.entries(values)
          .filter(([, v]) => Number(v) > 0)
          .map(([purityId, v]) => ({ purityId: Number(purityId), ratePerGram: Number(v) })),
      }),
    onSuccess: () => {
      toast(t('rates.saved'), 'success');
      queryClient.invalidateQueries({ queryKey: ['rates'] });
      queryClient.invalidateQueries({ queryKey: ['loans', 'valuation'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!Object.values(values).some((v) => Number(v) > 0)) {
      setError(t('rates.enter_one'));
      return;
    }
    save.mutate();
  };

  // date -> purityId -> rate (branch rate wins over shop-wide)
  const table = useMemo(() => {
    const byDate = new Map<string, Map<number, { rate: number; branch: boolean }>>();
    for (const r of history) {
      const m = byDate.get(r.effectiveDate) ?? new Map();
      const cur = m.get(r.purityId);
      if (!cur || (!cur.branch && r.branchId != null)) m.set(r.purityId, { rate: r.ratePerGram, branch: r.branchId != null });
      byDate.set(r.effectiveDate, m);
    }
    return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [history]);

  const purities = day?.rates ?? [];
  // Purity 4 is the silver code (named "N/A" in the purity list).
  const purityName = (p: { purityId: number; purityName: string; purityNameTa: string }) =>
    p.purityId === 4 ? t('rates.silver') : i18n.language.startsWith('ta') ? p.purityNameTa || p.purityName : p.purityName;
  const kdmSeries = table
    .map(([, m]) => m.get(1)?.rate)
    .filter((v): v is number => v != null)
    .reverse();

  const yesterday = addDays(date, -1);
  const yRow = table.find(([d]) => d === yesterday)?.[1];
  const inr = (v: number) => `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const tiers = lending?.ltvTiers ?? [];
  const tierLabel = (i: number) => {
    const prev = i > 0 ? tiers[i - 1].upTo : null;
    const up = tiers[i].upTo;
    if (up == null) return prev ? t('rates.tier_above', { amount: inr(prev) }) : t('rates.tier_all');
    return prev ? t('rates.tier_between', { from: inr(prev), to: inr(up) }) : t('rates.tier_upto', { amount: inr(up) });
  };

  return (
    <div data-testid="master-rates-page">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <div className="min-w-0 space-y-5">
          <form onSubmit={onSubmit}>
            <Card className="p-0">
              <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-[18px]">
                <h2 className="m-0 text-lg font-bold text-ink">{t('rates.todays_rates', { date })}</h2>
                <div className="flex flex-wrap gap-3">
                  <Field label={t('rates.date')}>
                    <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
                  </Field>
                  <Field label={t('rates.applies_to')}>
                    <Select value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'branch')}>
                      <option value="all">{t('rates.all_branches')}</option>
                      <option value="branch">{t('rates.this_branch', { branch: currentBranch?.name ?? '' })}</option>
                    </Select>
                  </Field>
                </div>
              </div>
              <table className="mt-3 w-full text-sm" data-testid="rates-table">
                <thead>
                  <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                    <th className="px-5 py-2.5">{t('rates.purity')}</th>
                    <th className="px-3 py-2.5 text-right">{t('rates.yesterday')}</th>
                    <th className="px-3 py-2.5">{t('rates.today')}</th>
                    <th className="px-5 py-2.5 text-right">{t('rates.change')}</th>
                  </tr>
                </thead>
                <tbody>
                  {purities.map((p) => {
                    const y = yRow?.get(p.purityId)?.rate;
                    const now = Number(values[p.purityId]) || 0;
                    const ch = y != null && now > 0 ? now - y : null;
                    return (
                      <tr key={p.purityId} className="border-b border-line last:border-0">
                        <td className="px-5 py-2 font-semibold">
                          {purityName(p)}
                          {p.scope === 'branch' && <span className="block text-xs font-normal text-ink-2">{t('rates.branch_rate')}</span>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-ink-2">{y != null ? inr(y) : '—'}</td>
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.01"
                            aria-label={purityName(p)}
                            disabled={!canEdit}
                            value={values[p.purityId] ?? ''}
                            placeholder="₹"
                            className="max-w-36"
                            onChange={(e) => setValues((v) => ({ ...v, [p.purityId]: e.target.value }))}
                          />
                        </td>
                        <td className={cn('px-5 py-2 text-right tabular-nums', ch != null && ch > 0 && 'text-[#1E7A44]', ch != null && ch < 0 && 'text-[#B03A2E]')}>
                          {ch == null ? '—' : `${ch > 0 ? '+' : ch < 0 ? '−' : ''} ${inr(Math.abs(ch))}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="flex flex-wrap items-center gap-3 px-5 py-4">
                {canEdit ? (
                  <Button type="submit" disabled={save.isPending} className="bg-gold text-navy hover:bg-[#d9a93c]">
                    {t('rates.save')}
                  </Button>
                ) : (
                  <p className="text-sm text-ink-2">{t('rates.read_only')}</p>
                )}
                <span className="text-xs text-ink-2">{t('rates.save_hint')}</span>
              </div>
              {error && (
                <div className="px-5 pb-4">
                  <Alert>{error}</Alert>
                </div>
              )}
            </Card>
          </form>

          <Card className="p-0" data-testid="schemes">
            <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('rates.schemes_title')}</h2>
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                  <th className="px-5 py-2.5">{t('rates.scheme')}</th>
                  <th className="px-3 py-2.5">{t('rates.loan_amount')}</th>
                  <th className="px-3 py-2.5">{t('rates.rate_month')}</th>
                  <th className="px-3 py-2.5">{t('rates.method')}</th>
                  <th className="px-3 py-2.5">{t('rates.penal')}</th>
                  <th className="px-5 py-2.5">{t('rates.advance')}</th>
                </tr>
              </thead>
              <tbody>
                {slabs.map((sl) => (
                  <tr key={sl.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-2">{commodityName(sl.commodityTypeId, sl.commodityTypeName)} · {t('rates.general')}</td>
                    <td className="px-3 py-2 tabular-nums">{inr(sl.minAmount)} – {inr(sl.maxAmount)}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {sl.taxPercentageGenCus}%
                      {sl.taxPercentageOtherShop !== sl.taxPercentageGenCus && <span className="text-ink-2"> · {t('rates.other_shop')} {sl.taxPercentageOtherShop}%</span>}
                    </td>
                    <td className="px-3 py-2">{sl.interestMethod === 'reducing' ? t('rates.reducing') : t('rates.flat')}</td>
                    <td className="px-3 py-2">{sl.penalRatePerMonth ? `+${sl.penalRatePerMonth}%` : '—'}</td>
                    <td className="px-5 py-2">{sl.advanceInterestMonths ? t('rates.months', { count: sl.advanceInterestMonths }) : '—'}</td>
                  </tr>
                ))}
                {slabs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-5 text-center text-ink-2">{t('rates.no_schemes')}</td>
                  </tr>
                )}
              </tbody>
            </table>
            {canManage && (
              <div className="px-5 py-4">
                <Link to="/masters/interest-declarations" className="flex min-h-10 items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink no-underline hover:no-underline">
                  {t('rates.edit_schemes')}
                </Link>
              </div>
            )}
          </Card>

          <Card className="p-0">
            <h2 className="m-0 flex items-center gap-3 px-5 pt-[18px] text-lg font-bold text-ink">
              {t('rates.history_title')}
              {kdmSeries.length > 1 && <Sparkline points={kdmSeries} />}
            </h2>
            {table.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-2">{t('rates.no_history')}</p>
            ) : (
              <table className="mt-2 w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                    <th className="px-5 py-2.5">{t('rates.date')}</th>
                    {purities.map((p) => (
                      <th key={p.purityId} className="px-3 py-2.5 text-right">{purityName(p)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.slice(0, 10).map(([d, m]) => (
                    <tr key={d} className="border-b border-line last:border-0">
                      <td className="px-5 py-2">{d.split('-').reverse().join('-')}</td>
                      {purities.map((p) => (
                        <td key={p.purityId} className="px-3 py-2 text-right tabular-nums">{m.get(p.purityId) ? inr(m.get(p.purityId)!.rate) : '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <Card data-testid="lending-limit">
          <h2 className="m-0 mb-2 text-lg font-bold text-ink">{t('rates.lending_title')}</h2>
          <dl className="space-y-1.5 text-sm">
            {tiers.map((tier, i) => (
              <div key={i} className="flex justify-between gap-3">
                <dt className="text-ink-2">{tierLabel(i)}</dt>
                <dd className="font-semibold">{t('rates.of_value', { pct: tier.percent })}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3">
              <dt className="text-ink-2">{t('rates.above_cap')}</dt>
              <dd className="font-semibold">{t('rates.needs_approval')}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-2">{t('rates.block_without_rate')}</dt>
              <dd className="font-semibold">{lending?.blockLoansWithoutRate ? t('rates.yes') : t('rates.no')}</dd>
            </div>
          </dl>
          {canManage && (
            <Link to="/settings/lending" className="mt-3 flex min-h-10 items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink no-underline hover:no-underline">
              {t('rates.edit_limits')}
            </Link>
          )}
        </Card>
      </div>
    </div>
  );
}
