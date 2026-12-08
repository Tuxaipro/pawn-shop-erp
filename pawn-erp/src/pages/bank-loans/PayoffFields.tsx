import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { PaymentMode, ReleaseQuote } from '../../api/bankLoans';
import { cn } from '../../lib/cn';
import { Field, Input } from '../../components/ui/Input';

const inr2 = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dmy = (iso: string) => iso.split('-').reverse().join('-');

export interface PayoffState {
  amount: string;
  interest: string;
  mode: PaymentMode;
}

export const emptyPayoff: PayoffState = { amount: '', interest: '', mode: 'cash' };

/**
 * Release form block: principal + interest to date from the server, the suggested payoff
 * prefilled (staff can change it), how much of it is interest, and cash or bank.
 */
export function PayoffFields({
  quote,
  loading,
  value,
  onChange,
}: {
  quote: ReleaseQuote | undefined;
  loading: boolean;
  value: PayoffState;
  onChange: (v: PayoffState) => void;
}) {
  const { t } = useTranslation('bankLoan');

  // Prefill whenever the suggestion changes (other pledges or another date picked).
  useEffect(() => {
    if (!quote) return;
    onChange({ ...value, amount: String(quote.total), interest: String(quote.interest) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote?.total, quote?.interest]);

  const principalPaid = Math.max(0, (Number(value.amount) || 0) - (Number(value.interest) || 0));

  return (
    <div className="space-y-3" data-testid="payoff">
      {loading && !quote && <p className="text-sm text-ink-2">{t('payoff.loading')}</p>}
      {quote && (
        <dl className="m-0 space-y-1 rounded-[10px] bg-page px-3 py-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-2">{t('payoff.principal')}</dt>
            <dd className="m-0 tabular-nums">{inr2(quote.principal)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-ink-2">
              {t('payoff.interest')}
              {quote.ratePercent > 0 && quote.interestFrom && (
                <span className="block text-xs">
                  {t('payoff.interest_detail', { rate: quote.ratePercent, days: quote.days, from: dmy(quote.interestFrom) })}
                </span>
              )}
            </dt>
            <dd className="m-0 tabular-nums">{inr2(quote.interest)}</dd>
          </div>
          <div className="flex justify-between border-t border-line pt-1 font-semibold">
            <dt>{t('payoff.total')}</dt>
            <dd className="m-0 tabular-nums">{inr2(quote.total)}</dd>
          </div>
          {quote.ratePercent <= 0 && <p className="m-0 text-xs text-ink-2">{t('payoff.no_rate')}</p>}
        </dl>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('payoff.amount_repaid')} required>
          <Input
            type="number"
            min={0}
            step="0.01"
            value={value.amount}
            onChange={(e) => onChange({ ...value, amount: e.target.value })}
            required
          />
        </Field>
        <Field label={t('payoff.interest_paid')}>
          <Input
            type="number"
            min={0}
            step="0.01"
            value={value.interest}
            onChange={(e) => onChange({ ...value, interest: e.target.value })}
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2">
        <span>{t('payoff.principal_paid', { amount: inr2(principalPaid) })}</span>
        {quote && Number(value.amount) !== quote.total && (
          <button
            type="button"
            className="font-semibold text-[#8A6100] underline"
            onClick={() => onChange({ ...value, amount: String(quote.total), interest: String(quote.interest) })}
          >
            {t('payoff.use_suggested')}
          </button>
        )}
      </div>
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-1 text-sm font-semibold text-ink">{t('payoff.paid_from')}</legend>
        <div className="flex gap-2">
          {(['cash', 'bank'] as const).map((m) => (
            <label
              key={m}
              className={cn(
                'flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm font-semibold',
                value.mode === m ? 'border-navy bg-navy text-white' : 'border-line-2 bg-white text-ink'
              )}
            >
              <input
                type="radio"
                name="payoff-mode"
                className="sr-only"
                checked={value.mode === m}
                onChange={() => onChange({ ...value, mode: m })}
              />
              {t(`payoff.mode_${m}`)}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-ink-2">{t(`payoff.mode_${value.mode}_note`)}</p>
      </fieldset>
    </div>
  );
}

/** Body fields for the release APIs; interest is only sent when staff filled it in. */
export function payoffBody(v: PayoffState) {
  return {
    amountRepaid: Number(v.amount) || 0,
    ...(v.interest.trim() !== '' ? { interestPaid: Number(v.interest) || 0 } : {}),
    paymentMode: v.mode,
  };
}
