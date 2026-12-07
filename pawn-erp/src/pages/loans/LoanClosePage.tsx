import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { isApprovalPending } from '../../api/client';
import { loansApi } from '../../api/loans';
import { renewalsApi } from '../../api/modules';
import { useBranch } from '../../context/BranchContext';
import { PageHeader } from '../../components/PageHeader';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Input';
import { todayISOLocal } from '../../lib/formatDate';
import { CounterGrid, StepCard } from '../../components/counter/StepCard';
import { CounterSummary, inr } from '../../components/counter/CounterSummary';
import { PledgeCard } from '../../components/counter/PledgeCard';
import { PledgeFinder } from '../../components/counter/PledgeFinder';
import { useCounterLoan } from '../../components/counter/useCounterLoan';

/**
 * Close & release (F5): settle a pledge in full and hand back the gold.
 * Opened from a loan (/loans/:id/close) or from the counter (/renewals/close, with a finder).
 */
export function LoanClosePage() {
  const { t } = useTranslation(['renewal', 'loan', 'common']);
  const { branchId } = useBranch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { id } = useParams<{ id: string }>();
  const counter = useCounterLoan();
  const loanId = Number(id) || counter.loanId;

  const [settledAmount, setSettledAmount] = useState('');
  const [loanSettledDate, setLoanSettledDate] = useState(todayISOLocal());
  const [interestDisAmt, setInterestDisAmt] = useState('');
  const [securityPin, setSecurityPin] = useState('');
  const [error, setError] = useState('');
  const [closed, setClosed] = useState<{ id: number; invoiceNo: number } | null>(null);

  const { data: loan, isLoading: loanLoading, error: loanError } = useQuery({
    queryKey: ['loans', branchId, loanId],
    queryFn: () => loansApi.get(loanId, branchId),
    enabled: loanId > 0 && !closed,
  });

  const { data: preview, isLoading: previewLoading } = useQuery({
    queryKey: ['renewals', 'preview', branchId, loanId, loanSettledDate],
    queryFn: () => renewalsApi.preview(loanId, branchId, loanSettledDate),
    enabled: loanId > 0 && loan?.settlementStatus === 0 && !closed,
  });

  const calc = preview?.calculation;
  const partPaymentTotal = preview?.partPaymentTotal ?? loan?.partPayments.reduce((s, p) => s + p.amount, 0) ?? 0;
  const amountDue = calc?.netPayable ?? 0;
  const discount = Number(interestDisAmt) || 0;
  const dueAfterDiscount = Math.max(0, amountDue - discount);
  const [amountTouched, setAmountTouched] = useState(false);

  // Keep "amount received" on the amount due until the cashier types something else.
  useEffect(() => {
    if (calc && !amountTouched) setSettledAmount(String(Math.round(dueAfterDiscount)));
  }, [calc, dueAfterDiscount, amountTouched]);

  const mutation = useMutation({
    mutationFn: () =>
      renewalsApi.close(loanId, branchId, {
        settledAmount: Number(settledAmount),
        loanSettledDate,
        interestDisAmt: discount,
        securityPin,
      }),
    onSuccess: () => {
      setClosed({ id: loanId, invoiceNo: loan!.invoiceNo });
      queryClient.invalidateQueries({ queryKey: ['loans', branchId] });
      queryClient.invalidateQueries({ queryKey: ['renewals'] });
    },
    onError: (e: Error) => !isApprovalPending(e) && setError(e.message),
  });

  const reset = () => {
    setClosed(null);
    setSettledAmount('');
    setAmountTouched(false);
    setInterestDisAmt('');
    setSecurityPin('');
    setError('');
    mutation.reset();
    if (id) navigate('/renewals/close');
    else counter.clear();
  };

  const header = <PageHeader title={t('close.title')} subtitle={t('close.subtitle')} />;

  if (closed) {
    return (
      <div>
        {header}
        <Card className="max-w-xl" data-testid="close-success">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E3F2E9] text-[#1E5E38]" aria-hidden="true">
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m5 12 5 5L20 7" /></svg>
            </span>
            <h2 className="m-0 text-lg font-bold text-ink">{t('close.success_title')}</h2>
          </div>
          <p className="mt-3 text-sm text-ink-2">{t('close.success_body', { no: closed.invoiceNo })}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link to={`/loans/${closed.id}`} className="no-underline">
              <Button type="button">{t('counter.view_pledge')}</Button>
            </Link>
            <Button type="button" variant="secondary" onClick={reset}>
              {t('close.close_another')}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const isOpen = loan?.settlementStatus === 0;
  const hasBankDeposit = loan?.bankDeposits?.some((b) => !b.isBankSettled) ?? false;
  const canClose = !!loan && isOpen && !hasBankDeposit;

  const finder = (
    <StepCard step={1} title={t('counter.find_title')}>
      {loan ? (
        <PledgeCard loan={loan} onChange={reset} />
      ) : (
        <PledgeFinder onSelect={counter.select} initialQuery={counter.initialQuery} />
      )}
      {loanError && (
        <div className="mt-3">
          <Alert>{(loanError as Error).message}</Alert>
        </div>
      )}
      {(loanLoading || previewLoading) && loanId > 0 && <p className="mt-3 text-sm text-ink-2">{t('common:loading')}</p>}
      {loan && !isOpen && (
        <div className="mt-3">
          <Alert>{t('record.closed_loan')}</Alert>
        </div>
      )}
      {loan && hasBankDeposit && (
        <div className="mt-3">
          <Alert>{t('close.bank_deposit')}</Alert>
        </div>
      )}
    </StepCard>
  );

  if (!canClose) {
    return (
      <div>
        {header}
        <div className="max-w-4xl">{finder}</div>
      </div>
    );
  }

  const received = Number(settledAmount) || 0;
  const shortBy = Math.max(0, Math.round(dueAfterDiscount - received));

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!settledAmount || !securityPin) {
      setError(t('loan:close_loan.errors.required'));
      return;
    }
    mutation.mutate();
  };

  return (
    <div>
      {header}
      <form onSubmit={handleSubmit} noValidate>
        <CounterGrid
          aside={
            <CounterSummary
              data-testid="close-summary"
              title={t('close.summary')}
              lines={[
                { label: t('record.outstanding'), value: inr(loan.loanAmount) },
                { label: t('renew.interest_months', { months: calc?.totalMonths ?? '—' }), value: inr(calc?.interestAmount ?? 0) },
                ...(partPaymentTotal > 0 ? [{ label: t('record.part_paid'), value: inr(partPaymentTotal), tone: 'minus' as const }] : []),
                ...(discount > 0 ? [{ label: t('record.discount'), value: inr(discount), tone: 'minus' as const }] : []),
              ]}
              totalLabel={t('close.collect')}
              totalValue={inr(dueAfterDiscount)}
              totalTestId="close-due"
              note={t('loan:fields.security_pin_hint')}
            >
              {error && <Alert>{error}</Alert>}
              <Field label={t('record.security_pin')} required>
                <Input type="password" autoComplete="off" value={securityPin} onChange={(e) => setSecurityPin(e.target.value)} data-testid="close-pin" />
              </Field>
              <Button type="submit" className="min-h-11 w-full" disabled={mutation.isPending} data-testid="close-submit">
                {mutation.isPending ? t('close.submitting') : t('close.submit', { amount: inr(received) })}
              </Button>
            </CounterSummary>
          }
        >
          {finder}

          <StepCard step={2} title={t('close.settlement')}>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t('loan:close_loan.settled_date')} required>
                <Input type="date" value={loanSettledDate} max={todayISOLocal()} onChange={(e) => setLoanSettledDate(e.target.value)} />
              </Field>
              <Field label={t('record.discount')}>
                <Input type="number" min="0" step="1" placeholder="0" value={interestDisAmt} onChange={(e) => setInterestDisAmt(e.target.value)} />
              </Field>
              <Field label={t('close.received')} required>
                <Input
                  type="number"
                  min="0"
                  step="1"
                  value={settledAmount}
                  onChange={(e) => {
                    setAmountTouched(true);
                    setSettledAmount(e.target.value);
                  }}
                  data-testid="close-amount"
                />
              </Field>
            </div>
            {shortBy > 0 && <p className="mt-3 mb-0 rounded-xl bg-[#FBF3DF] px-4 py-2.5 text-sm text-gold-ink-2">{t('close.short', { amount: inr(shortBy) })}</p>}
            <p className="mt-3 mb-0 text-sm text-ink-2">{t('close.release_note')}</p>
          </StepCard>
        </CounterGrid>
      </form>
    </div>
  );
}
