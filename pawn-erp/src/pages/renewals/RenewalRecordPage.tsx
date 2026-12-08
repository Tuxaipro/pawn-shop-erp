import { todayInIndia } from '../../lib/todayIndia';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ApiError, isApprovalPending } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { ValuationPanel } from '../../components/loans/ValuationPanel';
import { loansApi } from '../../api/loans';
import { renewalsApi, type RenewLoanResult } from '../../api/modules';
import { useBranch } from '../../context/BranchContext';
import { amountInWords } from '../../lib/amountInWords';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/PageHeader';
import { CounterGrid, StepCard } from '../../components/counter/StepCard';
import { CounterSummary, inr } from '../../components/counter/CounterSummary';
import { PledgeCard } from '../../components/counter/PledgeCard';
import { PledgeFinder } from '../../components/counter/PledgeFinder';
import { useCounterLoan } from '../../components/counter/useCounterLoan';

export function RenewalRecordPage() {
  const { t } = useTranslation(['renewal', 'common']);
  const { t: tLoan } = useTranslation('loan');
  const { branchId } = useBranch();
  const queryClient = useQueryClient();
  const { loanId, initialQuery, select, clear } = useCounterLoan();

  const [loanDate, setLoanDate] = useState(todayInIndia());
  const [newInvoiceNo, setNewInvoiceNo] = useState('');
  const [newLoanAmount, setNewLoanAmount] = useState('');
  const [interestDisAmt, setInterestDisAmt] = useState('');
  const [renewalFee, setRenewalFee] = useState('');
  const [securityPin, setSecurityPin] = useState('');
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState<RenewLoanResult | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const { user } = useAuth();
  const canOverrideLtv = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_MANAGER';

  const { data: loan, isLoading: loanLoading, error: loanError } = useQuery({
    queryKey: ['loans', branchId, loanId],
    queryFn: () => loansApi.get(loanId, branchId),
    enabled: loanId > 0 && !success,
  });

  const { data: preview, isLoading: previewLoading } = useQuery({
    queryKey: ['renewals', 'preview', branchId, loanId, loanDate],
    queryFn: () => renewalsApi.preview(loanId, branchId, loanDate),
    enabled: loanId > 0 && loan?.settlementStatus === 0 && !success,
  });

  // The renewed loan is a new loan on the same gold: value it at the renewal date's rate.
  const valuationItems = (loan?.items ?? []).map((i) => ({
    subCategoryId: i.subCategoryId,
    itemId: i.itemId,
    purityId: i.purityId,
    noOfItems: i.noOfItems,
    // Older and imported loans may have only the net weight (same rule as the server).
    grossWeight: i.grossWeight > 0 ? i.grossWeight : i.netWeight,
    stoneWeight: i.grossWeight > 0 ? i.stoneWeight : 0,
    wastageWeight: i.grossWeight > 0 ? i.wastageWeight : 0,
    netWeight: i.netWeight,
  }));
  const newAmount = Number(newLoanAmount) || 0;
  const { data: valuation } = useQuery({
    queryKey: ['loans', 'valuation', 'renewal', branchId, loanId, loanDate, newAmount],
    queryFn: () =>
      loansApi.valuation(branchId, {
        loanDate,
        commodityType: loan!.commodityTypeCode,
        loanAmount: newAmount > 0 ? newAmount : undefined,
        items: valuationItems,
      }),
    enabled: !!loan && valuationItems.length > 0 && loan.settlementStatus === 0 && !success,
    staleTime: 0,
  });
  const overCap = valuation?.ltv?.exceedsCap
    ? { eligibleAmount: valuation.ltv.eligibleAmount, capPercent: valuation.ltv.capPercent }
    : null;

  // Start from the same amount as the current loan.
  useEffect(() => {
    if (loan && !success) setNewLoanAmount(String(loan.loanAmount));
  }, [loan?.id, loan?.loanAmount, success]);

  const renewMutation = useMutation({
    mutationFn: () =>
      renewalsApi.renew(loanId, branchId, {
        newInvoiceNo: Number(newInvoiceNo),
        newLoanAmount: newAmount,
        loanAmountWords: amountInWords(newAmount),
        loanDate,
        interestDisAmt: Number(interestDisAmt) || 0,
        renewalFee: fee,
        securityPin,
        ...(overCap && overrideReason.trim() ? { ltvOverride: { reason: overrideReason.trim() } } : {}),
      }),
    onSuccess: (result) => {
      setSuccess(result);
      queryClient.invalidateQueries({ queryKey: ['renewals'] });
      queryClient.invalidateQueries({ queryKey: ['loans', branchId] });
    },
    onError: (e: Error) => {
      if (isApprovalPending(e)) return;
      if (e instanceof ApiError && e.code === 'LTV_EXCEEDED') {
        const d = e.details as { eligibleAmount: number; capPercent: number };
        const key = canOverrideLtv ? 'valuation.exceeded_can_override' : 'valuation.exceeded_request';
        setFormError(tLoan(key, { eligible: d.eligibleAmount.toLocaleString('en-IN'), cap: d.capPercent }));
      } else if (e instanceof ApiError && e.code === 'RATE_MISSING') {
        setFormError(tLoan('valuation.rate_missing_submit'));
      } else {
        setFormError(e.message);
      }
    },
  });

  const isOpen = loan?.settlementStatus === 0;
  const hasBankDeposit = loan?.bankDeposits?.some((b) => !b.isBankSettled) ?? false;
  const canRenew = !!loan && isOpen && !hasBankDeposit && preview?.canRenew !== false;
  const calc = preview?.calculation;
  const partPaymentTotal = preview?.partPaymentTotal ?? loan?.partPayments.reduce((s, p) => s + p.amount, 0) ?? 0;
  const amountDue = calc?.netPayable ?? 0;
  const discount = Number(interestDisAmt) || 0;
  const dueAfterDiscount = Math.max(0, amountDue - discount);
  const penalInterest = calc?.penalInterest ?? 0;
  const advanceCredit = calc?.advanceInterestCredit ?? 0;
  const fee = Math.max(0, Number(renewalFee) || 0);
  const oldAmount = loan?.loanAmount ?? 0;
  const topUp = Math.max(0, newAmount - oldAmount);
  // Same maths as the server (renewal-summary.ts): due on old loan + fee - new loan.
  const cashFromCustomer = Math.max(0, dueAfterDiscount + fee - newAmount);
  const cashToCustomer = Math.max(0, newAmount - dueAfterDiscount - fee);

  function resetAll() {
    setSuccess(null);
    clear();
    setNewInvoiceNo('');
    setInterestDisAmt('');
    setRenewalFee('');
    setSecurityPin('');
    setOverrideReason('');
    setFormError('');
    renewMutation.reset();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!newInvoiceNo || !newLoanAmount || !loanDate || !securityPin) {
      setFormError(t('record.errors.required'));
      return;
    }
    if (newAmount <= 0) {
      setFormError(t('record.errors.invalid_amount'));
      return;
    }
    if (overCap && overrideReason.trim().length < 5) {
      setFormError(tLoan('valuation.override_reason_required'));
      return;
    }
    try {
      const check = await loansApi.checkInvoice(Number(newInvoiceNo), branchId);
      if (!check.available) {
        setFormError(t('record.errors.duplicate_invoice'));
        return;
      }
    } catch {
      /* proceed — server validates */
    }
    renewMutation.mutate();
  }

  const header = <PageHeader title={t('renew.title')} subtitle={t('renew.subtitle')} />;

  if (success) {
    return (
      <div>
        {header}
        <Card className="max-w-xl" data-testid="renew-success">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E3F2E9] text-[#1E5E38]" aria-hidden="true">
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m5 12 5 5L20 7" /></svg>
            </span>
            <h2 className="m-0 text-lg font-bold text-ink">{t('record.success_title')}</h2>
          </div>
          <p className="mt-3 text-sm text-ink-2">
            {t('record.success_body', { oldReceipt: success.oldInvoiceNo, newReceipt: success.newLoan.invoiceNo })}
          </p>
          {success.settlement && (
            <dl className="mt-4 space-y-1.5 text-sm" data-testid="renew-success-summary">
              {[
                { label: t('renew.due_now'), value: success.settlement.dueOnOldLoan },
                ...(success.settlement.renewalFee > 0 ? [{ label: t('renew.fee'), value: success.settlement.renewalFee }] : []),
                { label: t('record.new_amount'), value: success.settlement.newLoanAmount },
                success.settlement.cashToCustomer > 0
                  ? { label: t('record.cash_to_customer'), value: success.settlement.cashToCustomer, strong: true }
                  : { label: t('record.cash_from_customer'), value: success.settlement.cashFromCustomer, strong: true },
              ].map((row) => (
                <div key={row.label} className={`flex justify-between gap-4 ${'strong' in row ? 'border-t border-line pt-1.5 font-semibold text-ink' : 'text-ink-2'}`}>
                  <dt>{row.label}</dt>
                  <dd className="m-0">{inr(row.value)}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <a href={`/loans/${success.newLoan.id}/print`} target="_blank" rel="noopener noreferrer" className="no-underline">
              <Button type="button">{t('record.print_new')}</Button>
            </a>
            <Link to={`/loans/${success.newLoan.id}`} className="no-underline">
              <Button type="button" variant="secondary">{t('record.view_new')}</Button>
            </Link>
            <Button type="button" variant="secondary" onClick={resetAll}>
              {t('record.renew_another')}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const finder = (
    <StepCard step={1} title={t('counter.find_title')}>
      {loan ? <PledgeCard loan={loan} onChange={resetAll} /> : <PledgeFinder onSelect={select} initialQuery={initialQuery} />}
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
          <Alert>{t('record.bank_deposit')}</Alert>
        </div>
      )}
      {loan && isOpen && !hasBankDeposit && preview && !preview.canRenew && (
        <div className="mt-3">
          <Alert>{t('record.cannot_renew')}</Alert>
        </div>
      )}
    </StepCard>
  );

  if (!canRenew) {
    return (
      <div>
        {header}
        <div className="max-w-4xl">{finder}</div>
      </div>
    );
  }

  const settleTone = cashToCustomer > 0 ? 'green' : cashFromCustomer > 0 ? 'navy' : 'muted';

  return (
    <div>
      {header}
      <form onSubmit={handleSubmit} noValidate>
        <CounterGrid
          aside={
            <CounterSummary
              data-testid="renew-summary"
              title={t('renew.summary')}
              lines={[
                { label: t('record.outstanding'), value: inr(oldAmount) },
                { label: t('renew.interest_months', { months: calc?.totalMonths ?? '—' }), value: inr(calc?.interestAmount ?? 0) },
                ...(penalInterest > 0
                  ? [{ label: t('renew.penal_months', { months: calc?.penalMonths ?? 0 }), value: inr(penalInterest), testId: 'renew-penal' }]
                  : []),
                ...(partPaymentTotal > 0 ? [{ label: t('record.part_paid'), value: inr(partPaymentTotal), tone: 'minus' as const }] : []),
                ...(advanceCredit > 0 ? [{ label: t('renew.advance_credit'), value: inr(advanceCredit), tone: 'minus' as const }] : []),
                ...(discount > 0 ? [{ label: t('record.discount'), value: inr(discount), tone: 'minus' as const }] : []),
                { label: t('renew.due_now'), value: inr(dueAfterDiscount), tone: 'strong' as const, testId: 'renew-due' },
                ...(fee > 0 ? [{ label: t('renew.fee'), value: inr(fee), testId: 'renew-fee' }] : []),
                { label: t('record.new_amount'), value: inr(newAmount) },
                ...(topUp > 0 ? [{ label: t('record.top_up'), value: inr(topUp) }] : []),
              ]}
              totalLabel={cashToCustomer > 0 ? t('record.cash_to_customer') : cashFromCustomer > 0 ? t('record.cash_from_customer') : t('renew.nothing_to_settle')}
              totalValue={inr(cashToCustomer > 0 ? cashToCustomer : cashFromCustomer)}
              totalTone={settleTone}
              totalTestId="renew-settle"
              note={tLoan('fields.security_pin_hint')}
            >
              {formError && <Alert>{formError}</Alert>}
              <Field label={t('record.security_pin')} required>
                <Input type="password" autoComplete="off" value={securityPin} onChange={(e) => setSecurityPin(e.target.value)} data-testid="renew-pin" />
              </Field>
              <Button type="submit" className="min-h-10 w-full" disabled={renewMutation.isPending} data-testid="renew-submit">
                {renewMutation.isPending ? t('record.submitting') : t('record.submit')}
              </Button>
            </CounterSummary>
          }
        >
          {finder}

          <StepCard step={2} title={t('renew.terms')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('record.renewal_date')} required>
                <Input type="date" value={loanDate} max={todayInIndia()} onChange={(e) => setLoanDate(e.target.value)} />
              </Field>
              <Field label={t('record.new_receipt')} required>
                <Input type="number" min={1} value={newInvoiceNo} onChange={(e) => setNewInvoiceNo(e.target.value)} data-testid="renew-receipt" />
              </Field>
              <div>
                <Field label={t('record.new_amount')} required>
                  <Input type="number" min="1" step="1" value={newLoanAmount} onChange={(e) => setNewLoanAmount(e.target.value)} data-testid="renew-amount" />
                </Field>
                {newAmount > 0 && <p className="mt-1.5 mb-0 text-xs text-ink-2">{amountInWords(newAmount)}</p>}
              </div>
              <Field label={t('record.discount')}>
                <Input type="number" min="0" step="1" placeholder="0" value={interestDisAmt} onChange={(e) => setInterestDisAmt(e.target.value)} />
              </Field>
              <div>
                <Field label={t('renew.fee')}>
                  <Input type="number" min="0" step="1" placeholder="0" value={renewalFee} onChange={(e) => setRenewalFee(e.target.value)} data-testid="renew-fee-input" />
                </Field>
                <p className="mt-1.5 mb-0 text-xs text-ink-2">{t('renew.fee_hint')}</p>
              </div>
            </div>
          </StepCard>

          <StepCard step={3} title={t('renew.valuation')}>
            <ValuationPanel valuation={valuation ?? null} loanAmount={newAmount} commodityType={loan!.commodityTypeCode} />
            {overCap && (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
                <p className="m-0 text-sm font-semibold text-ink">{tLoan('valuation.override_title')}</p>
                <p className="mt-1 text-sm text-ink-2">
                  {tLoan(canOverrideLtv ? 'valuation.exceeded_can_override' : 'valuation.exceeded_request', {
                    eligible: overCap.eligibleAmount.toLocaleString('en-IN'),
                    cap: overCap.capPercent,
                  })}
                </p>
                <Field label={tLoan('valuation.override_reason')} required className="mt-3">
                  <Input
                    value={overrideReason}
                    minLength={5}
                    maxLength={500}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder={tLoan('valuation.override_placeholder')}
                  />
                </Field>
              </div>
            )}
          </StepCard>
        </CounterGrid>
      </form>
    </div>
  );
}
