import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { loansApi } from '../../api/loans';
import { ratesApi } from '../../api/masters';
import { useBranch } from '../../context/BranchContext';

/** Banner when today's gold rate is missing, plus the at-risk loans tile. */
export function RateAndRiskStrip() {
  const { t } = useTranslation();
  const { branchId } = useBranch();
  const { data: today } = useQuery({
    queryKey: ['rates', 'today', branchId],
    queryFn: () => ratesApi.today(branchId),
  });
  const { data: risk } = useQuery({
    queryKey: ['loans', 'at-risk', branchId],
    queryFn: () => loansApi.atRisk(branchId),
    enabled: !!today && !today.goldRateMissing,
  });

  const kdm = today?.rates.find((r) => r.purityId === 1)?.ratePerGram;

  return (
    <div className="space-y-3">
      {today?.goldRateMissing && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
          <span>{t('dashboard.rate_missing')}</span>
          <Link to="/masters/rates" className="rounded-lg bg-amber-900 px-3 py-1.5 font-medium text-white no-underline">
            {t('dashboard.enter_rate')}
          </Link>
        </div>
      )}
      {!today?.goldRateMissing && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Link
            to="/masters/rates"
            className="rounded-xl bg-white px-4 py-3 no-underline shadow-sm ring-1 ring-zinc-950/5 hover:bg-zinc-50"
          >
            <p className="text-xs font-medium text-zinc-500">{t('dashboard.todays_rate')}</p>
            <p className="mt-1 text-lg font-semibold text-zinc-950 tabular-nums">
              {kdm != null ? `₹${kdm.toLocaleString('en-IN')} / g` : '—'}
            </p>
          </Link>
          <Link
            to="/loans/at-risk"
            className="rounded-xl bg-white px-4 py-3 no-underline shadow-sm ring-1 ring-zinc-950/5 hover:bg-zinc-50"
          >
            <p className="text-xs font-medium text-zinc-500">
              {t('dashboard.at_risk', { pct: risk?.threshold ?? 90 })}
            </p>
            <p
              className={`mt-1 text-lg font-semibold tabular-nums ${risk && risk.items.length > 0 ? 'text-red-700' : 'text-zinc-950'}`}
            >
              {risk ? risk.items.length : '—'}
            </p>
          </Link>
        </div>
      )}
    </div>
  );
}
