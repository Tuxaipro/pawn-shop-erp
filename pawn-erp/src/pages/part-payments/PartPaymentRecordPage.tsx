import { todayInIndia } from '../../lib/todayIndia';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { interestApi } from '../../api/modules';
import { loansApi } from '../../api/loans';
import { useBranch } from '../../context/BranchContext';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/PageHeader';
import { upiApi, type PaymentIntent } from '../../api/upi';
import { QrCard } from '../../components/upi/UpiQrCard';
import { useModuleSettings } from '../../context/ModuleSettingsContext';
import { cn } from '../../lib/cn';
import { CounterGrid, StepCard } from '../../components/counter/StepCard';
import { CounterSummary, inr } from '../../components/counter/CounterSummary';
import { PledgeCard } from '../../components/counter/PledgeCard';
import { PledgeFinder } from '../../components/counter/PledgeFinder';
import { useCounterLoan } from '../../components/counter/useCounterLoan';

type Pay = 'interest' | 'part' | 'close';

export function PartPaymentRecordPage() {
  const { t } = useTranslation(['partPayment', 'renewal', 'common']);
  const { branchId } = useBranch();
  const queryClient = useQueryClient();
  const { loanId, initialQuery, select, clear } = useCounterLoan();

  const [amount, setAmount] = useState('');
  const [payDate, setPayDate] = useState(todayInIndia());
  const [choice, setChoice] = useState<Pay>('interest');
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  const [intent, setIntent] = useState<PaymentIntent | null>(null);
  const { hasFeature } = useModuleSettings();

  const { data: loan, isLoading: loanLoading, error: loanError, refetch: refetchLoan } = useQuery({
    queryKey: ['loans', branchId, loanId],
    queryFn: () => loansApi.get(loanId, branchId),
    enabled: loanId > 0,
  });

  const { data: interest, refetch: refetchInterest } = useQuery({
    queryKey: ['interest', branchId, loanId],
    queryFn: () => interestApi.forLoan(loanId, branchId),
    enabled: loanId > 0 && loan?.settlementStatus === 0,
  });

  const mutation = useMutation({
    mutationFn: (value: number) => interestApi.addPartPayment(branchId, { loanId, amount: value, payDate }),
    onSuccess: () => {
      setAmount('');
      queryClient.invalidateQueries({ queryKey: ['interest', branchId, loanId] });
      queryClient.invalidateQueries({ queryKey: ['loans', branchId, loanId] });
      queryClient.invalidateQueries({ queryKey: ['part-payments', branchId] });
      refetchLoan();
      refetchInterest();
    },
  });

  const makeQr = useMutation({
    mutationFn: () =>
      upiApi.create(branchId, {
        loanId,
        purpose: choice === 'interest' ? 'interest' : 'part_payment',
        amount: choice === 'part' ? Number(amount) : undefined,
      }),
    onSuccess: (i) => setIntent(i),
  });

  const pickAnother = () => {
    clear();
    setChoice('interest');
    setAmount('');
    setIntent(null);
    mutation.reset();
  };

  const isOpen = loan?.settlementStatus === 0;
  const hasBankDeposit = (loan?.bankDeposits?.length ?? 0) > 0;
  const canPay = isOpen && !hasBankDeposit;
  const calc = interest?.calculation;
  const totalPayable = calc?.totalPayable ?? loan?.interestCalculation?.totalPayable ?? 0;
  const partPaymentTotal = calc?.partPaymentTotal ?? loan?.partPayments.reduce((sum, p) => sum + p.amount, 0) ?? 0;
  const amountToPay = calc?.netPayable ?? Math.max(0, totalPayable - partPaymentTotal);
  const totalMonths = calc?.totalMonths ?? loan?.interestCalculation?.totalMonths ?? null;
  const principalLeft =
    (calc as { principalOutstanding?: number } | undefined)?.principalOutstanding ??
    Math.max(0, (loan?.loanAmount ?? 0) - (loan?.partPayments ?? []).reduce((a, p) => a + (p.principalPart ?? 0), 0));
  const interestDue = Math.max(0, Math.round(amountToPay - principalLeft));
  const receiving = choice === 'interest' ? interestDue : choice === 'close' ? amountToPay : Number(amount) || 0;
  const upiOn = hasFeature('upi');

  const choiceCard = (key: Pay, title: string, hint: string) => (
    <button
      key={key}
      type="button"
      role="radio"
      aria-checked={choice === key}
      data-testid={`pay-${key}`}
      onClick={() => {
        setChoice(key);
        setIntent(null);
      }}
      className={cn(
        'rounded-xl border-2 p-3 text-left transition',
        choice === key ? 'border-[#C9952B] bg-[#FFFBF0]' : 'border-line bg-white hover:border-navy'
      )}
    >
      <span className="block font-bold text-ink">{title}</span>
      <span className="block text-xs text-ink-2">{hint}</span>
    </button>
  );

  const finder = (
    <StepCard step={1} title={t('renewal:counter.find_title')}>
      {loan ? <PledgeCard loan={loan} onChange={pickAnother} /> : <PledgeFinder onSelect={select} initialQuery={initialQuery} />}
      {loanError && (
        <div className="mt-3">
          <Alert>{(loanError as Error).message}</Alert>
        </div>
      )}
      {loanLoading && loanId > 0 && <p className="mt-3 text-sm text-ink-2">{t('common:loading')}</p>}
      {loan && !isOpen && (
        <div className="mt-3">
          <Alert>{t('record.closed_loan')}</Alert>
        </div>
      )}
      {loan && hasBankDeposit && (
        <div className="mt-3">
          <Alert>{t('record.bank_deposit')}</Alert>
        </div>
      )}
    </StepCard>
  );

  return (
    <div>
      <PageHeader title={t('collect.title')} subtitle={t('collect.subtitle')} />

      {!loan || !canPay ? (
        <div className="max-w-4xl">{finder}</div>
      ) : (
        <CounterGrid
          aside={
            <CounterSummary
              data-testid="pay-summary"
              title={t('collect.summary')}
              lines={[
                { label: t('collect.interest_due', { months: totalMonths ?? '—' }), value: inr(interestDue) },
                { label: t('collect.principal_left'), value: inr(principalLeft) },
                ...(partPaymentTotal > 0 ? [{ label: t('collect.paid_earlier'), value: inr(partPaymentTotal) }] : []),
                { label: t('collect.to_close'), value: inr(amountToPay), tone: 'strong' as const },
                { label: t('collect.method'), value: choice === 'close' ? '—' : t(`collect.method_${method}`) },
              ]}
              totalLabel={t('collect.receiving')}
              totalValue={inr(receiving)}
              totalTestId="receiving"
              note={t('collect.whatsapp_note')}
            >
              {choice === 'close' ? (
                <Link
                  to={`/renewals/close?loanId=${loan.id}`}
                  className="flex min-h-10 items-center justify-center rounded-[10px] bg-gold text-sm font-semibold text-navy no-underline hover:bg-[#d9a838] hover:no-underline"
                >
                  {t('collect.open_close')}
                </Link>
              ) : method === 'cash' ? (
                <Button
                  type="button"
                  className="min-h-10 w-full"
                  disabled={receiving <= 0 || mutation.isPending}
                  onClick={() => mutation.mutate(receiving)}
                  data-testid="confirm-payment"
                >
                  {t('collect.confirm', { amount: inr(receiving) })}
                </Button>
              ) : null}
              {mutation.isSuccess && <p className="m-0 text-sm font-semibold text-[#1E7A44]">{t('collect.saved')}</p>}
              {mutation.error && <p className="m-0 text-sm text-red-700">{(mutation.error as Error).message}</p>}
            </CounterSummary>
          }
        >
          {finder}

          <StepCard step={2} title={t('collect.what')}>
            <div className="grid gap-3 sm:grid-cols-3" role="radiogroup">
              {choiceCard('interest', t('collect.interest_only'), t('collect.interest_hint', { amount: inr(interestDue) }))}
              {choiceCard('part', t('collect.part'), t('collect.part_hint'))}
              {choiceCard('close', t('collect.close'), t('collect.close_hint', { amount: inr(amountToPay) }))}
            </div>
            {choice === 'part' && (
              <Field label={t('fields.amount')} className="mt-4 max-w-xs">
                <Input type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="part-amount" autoFocus />
              </Field>
            )}
            {choice === 'close' && <p className="mt-4 mb-0 text-sm text-ink-2">{t('collect.close_note')}</p>}
          </StepCard>

          {choice !== 'close' && (
            <StepCard step={3} title={t('collect.how')}>
              <div className="inline-flex rounded-[10px] bg-page p-1" role="tablist">
                {(['cash', ...(upiOn ? (['upi'] as const) : [])] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={method === m}
                    data-testid={`method-${m}`}
                    onClick={() => setMethod(m)}
                    className={cn('min-h-9 rounded-lg px-4 text-sm font-semibold', method === m ? 'bg-white text-ink shadow-sm' : 'text-ink-2')}
                  >
                    {t(`collect.method_${m}`)}
                  </button>
                ))}
              </div>
              {method === 'cash' && (
                <div className="mt-4 flex flex-wrap items-end gap-3">
                  <Field label={t('fields.pay_date')}>
                    <Input type="date" value={payDate} max={todayInIndia()} onChange={(e) => setPayDate(e.target.value)} />
                  </Field>
                  <p className="mb-3 text-sm text-ink-2">{t('collect.cash_note')}</p>
                </div>
              )}
              {method === 'upi' && (
                <div className="mt-4">
                  {intent ? (
                    <QrCard
                      intent={intent}
                      onDone={() => {
                        setIntent(null);
                        setAmount('');
                        refetchLoan();
                        refetchInterest();
                        queryClient.invalidateQueries({ queryKey: ['part-payments', branchId] });
                      }}
                    />
                  ) : (
                    <Button type="button" disabled={receiving <= 0 || makeQr.isPending} onClick={() => makeQr.mutate()} data-testid="show-qr">
                      {t('collect.show_qr', { amount: inr(receiving) })}
                    </Button>
                  )}
                  {makeQr.error && <p className="mt-2 text-sm text-red-700">{(makeQr.error as Error).message}</p>}
                </div>
              )}
            </StepCard>
          )}
        </CounterGrid>
      )}
    </div>
  );
}
