import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { LoanDetail } from '../../api/loans';
import { formatDateIN } from '../../lib/formatDate';
import { localizedCommodity, localizedItemNames } from '../../lib/localizedItem';
import { cn } from '../../lib/cn';
import { Badge } from '../ui/Badge';
import { inr } from './CounterSummary';

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

/**
 * The picked pledge on the counter screens: who, which receipt, and the key loan facts,
 * with items and earlier payments one click away. Replaces the old three-card summary.
 */
export function PledgeCard({ loan, onChange, badges }: { loan: LoanDetail; onChange?: () => void; badges?: ReactNode }) {
  const { t, i18n } = useTranslation('renewal');
  const today = new Date().toISOString().slice(0, 10);
  const overdue = loan.settlementStatus === 0 && !!loan.renewalDate && loan.renewalDate < today;
  const weight = loan.commodityTypeCode === 'silver' ? loan.netWeightSilver : loan.netWeightGold;
  const customer = loan.customer as LoanDetail['customer'] & { mobileNo?: string };

  const facts: { label: string; value: ReactNode; alert?: boolean }[] = [
    { label: t('counter.loan_amount'), value: inr(loan.loanAmount) },
    { label: t('counter.loan_date'), value: formatDateIN(loan.loanDate) },
    { label: t('counter.renew_by'), value: formatDateIN(loan.renewalDate), alert: overdue },
    { label: t('counter.rate'), value: t('counter.rate_value', { rate: loan.interest }) },
    {
      label: localizedCommodity(loan.commodityTypeCode, loan.commodityTypeLabel, i18n.language),
      value: t('counter.weight_value', { g: weight.toFixed(3) }),
    },
  ];

  return (
    <div className="overflow-hidden rounded-xl border border-line" data-testid="pledge-card">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        {loan.customerPhotoUrl ? (
          <img src={loan.customerPhotoUrl} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FBF3DF] text-sm font-bold text-gold-ink-2">
            {initials(customer.name)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-base font-bold text-ink">{customer.name}</span>
            <span className="rounded-lg bg-navy px-2 py-0.5 text-xs font-bold text-white tabular-nums">#{loan.invoiceNo}</span>
            {overdue && <Badge variant="red">{t('counter.overdue')}</Badge>}
            {loan.atBank && <Badge variant="blue">{t('counter.at_bank', { bank: loan.atBank })}</Badge>}
            {badges}
          </div>
          <p className="m-0 mt-0.5 truncate text-xs text-ink-2">
            {[customer.fatherHusbandName, customer.mobileNo, loan.itemsSummary].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Link to={`/loans/${loan.id}`} className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-gold-ink hover:bg-page hover:no-underline">
            {t('counter.view_pledge')}
          </Link>
          {onChange && (
            <button type="button" onClick={onChange} className="rounded-lg border border-line-2 px-2.5 py-1.5 text-sm font-semibold text-ink hover:border-navy" data-testid="pledge-change">
              {t('counter.change')}
            </button>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-2 border-t border-line bg-page/60 sm:grid-cols-5">
        {facts.map((f) => (
          <div key={f.label} className="px-4 py-2.5">
            <dt className="text-[11px] font-semibold tracking-wide text-ink-2 uppercase">{f.label}</dt>
            <dd className={cn('m-0 mt-0.5 text-sm font-semibold tabular-nums', f.alert ? 'text-alert' : 'text-ink')}>{f.value}</dd>
          </div>
        ))}
      </dl>

      <details className="group border-t border-line">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-sm font-semibold text-ink hover:bg-page [&::-webkit-details-marker]:hidden">
          {t('counter.details', { items: loan.items.length, payments: loan.partPayments.length })}
          <svg className="h-4 w-4 text-ink-2 transition group-open:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>
        <div className="grid gap-4 px-4 pt-1 pb-4 lg:grid-cols-2">
          <div>
            <h3 className="m-0 mb-1.5 text-xs font-semibold tracking-wide text-ink-2 uppercase">{t('counter.items')}</h3>
            <ul className="m-0 list-none divide-y divide-line rounded-lg border border-line p-0 text-sm">
              {loan.items.map((item, i) => {
                const names = localizedItemNames(item, i18n.language);
                return (
                  <li key={i} className="flex justify-between gap-3 px-3 py-2">
                    <span className="text-ink">
                      {names.item}
                      {item.noOfItems > 1 ? ` × ${item.noOfItems}` : ''} <span className="text-ink-2">· {names.purity}</span>
                    </span>
                    <span className="font-semibold tabular-nums">{item.netWeight} g</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <h3 className="m-0 mb-1.5 text-xs font-semibold tracking-wide text-ink-2 uppercase">{t('counter.earlier_payments')}</h3>
            {loan.partPayments.length === 0 ? (
              <p className="m-0 rounded-lg bg-page px-3 py-2 text-sm text-ink-2">{t('counter.no_payments')}</p>
            ) : (
              <ul className="m-0 list-none divide-y divide-line rounded-lg border border-line p-0 text-sm">
                {loan.partPayments.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3 px-3 py-2">
                    <span className="text-ink-2">{formatDateIN(p.payDate)}</span>
                    <span className="font-semibold tabular-nums">{inr(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
