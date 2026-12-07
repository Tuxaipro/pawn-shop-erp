import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { CommodityType, Valuation } from '../../api/loans';
import { cn } from '../../lib/cn';
import { Card, CardTitle } from '../ui/Card';

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Live value of the pledged items at the day's rate, the eligible amount and an LTV meter. */
export function ValuationPanel({
  valuation,
  loanAmount,
  commodityType,
}: {
  valuation: Valuation | null;
  loanAmount: number;
  commodityType: CommodityType;
}) {
  const { t } = useTranslation('loan');
  if (!valuation) {
    return (
      <Card className="p-4">
        <CardTitle>{t('valuation.title')}</CardTitle>
        <p className="mt-2 text-sm text-zinc-500">{t('valuation.enter_weights')}</p>
      </Card>
    );
  }

  if (valuation.missingPurityIds.length > 0) {
    return (
      <Card className="p-4 ring-amber-300">
        <CardTitle>{t('valuation.title')}</CardTitle>
        <p className="mt-2 text-sm text-amber-800">
          {t('valuation.rate_missing', { date: valuation.rateDate })}{' '}
          <Link to="/masters/rates" className="font-medium underline">
            {t('valuation.enter_rate')}
          </Link>
        </p>
      </Card>
    );
  }

  const ltv = valuation.ltv;
  const pct = ltv?.ltvPercent ?? 0;
  const cap = ltv?.capPercent ?? 0;
  const over = !!ltv?.exceedsCap;
  const near = !over && ltv != null && pct >= cap - 5;
  const width = Math.min(100, cap > 0 ? (pct / cap) * 85 : 0); // the cap sits at 85% of the bar

  return (
    <Card className={cn('p-4', over && 'ring-red-300')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <CardTitle>{t('valuation.title')}</CardTitle>
        <span className="text-xs text-zinc-500">
          {t('valuation.rate_of', { date: valuation.rateDate })}
        </span>
      </div>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-zinc-500">{t(commodityType === 'gold' ? 'fields.gold_net_wt' : 'fields.silver_net_wt')}</dt>
          <dd className="font-medium text-zinc-950 tabular-nums">{valuation.totalNetWeight.toFixed(3)}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">{t('valuation.market_value')}</dt>
          <dd className="font-medium text-zinc-950 tabular-nums">{inr(valuation.marketValue ?? 0)}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">{t('valuation.eligible', { cap })}</dt>
          <dd className="font-medium text-zinc-950 tabular-nums">{ltv ? inr(ltv.eligibleAmount) : '—'}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">{t('valuation.ltv')}</dt>
          <dd className={cn('font-semibold tabular-nums', over ? 'text-red-700' : near ? 'text-amber-700' : 'text-emerald-700')}>
            {ltv && loanAmount > 0 ? `${pct.toFixed(2)}%` : '—'}
          </dd>
        </div>
      </dl>
      {ltv && loanAmount > 0 && (
        <div className="mt-3" aria-hidden>
          <div className="relative h-2 rounded-full bg-zinc-100">
            <div
              className={cn('h-2 rounded-full', over ? 'bg-red-600' : near ? 'bg-amber-500' : 'bg-emerald-600')}
              style={{ width: `${width}%` }}
            />
            <div className="absolute top-[-3px] h-[14px] w-0.5 bg-zinc-700" style={{ left: '85%' }} />
          </div>
          <p className={cn('mt-1 text-xs', over ? 'text-red-700' : 'text-zinc-500')}>
            {over ? t('valuation.over_cap', { cap }) : t('valuation.cap_marker', { cap })}
          </p>
        </div>
      )}
      <ul className="mt-3 space-y-0.5 text-xs text-zinc-500">
        {valuation.items.map((i, idx) => (
          <li key={idx} className="tabular-nums">
            {t('valuation.item_line', {
              n: idx + 1,
              net: i.netWeight.toFixed(3),
              rate: i.rateApplied?.toLocaleString('en-IN') ?? '—',
              value: i.itemValue != null ? inr(i.itemValue) : '—',
            })}
          </li>
        ))}
      </ul>
    </Card>
  );
}
