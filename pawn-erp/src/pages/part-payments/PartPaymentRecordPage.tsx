import { todayInIndia } from '../../lib/todayIndia';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { interestApi } from '../../api/modules';
import { loansApi } from '../../api/loans';
import { useBranch } from '../../context/BranchContext';
import { LoanRecordSummary, type SettlementRow } from '../../components/loans/LoanRecordSummary';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/PageHeader';
import { Link } from 'react-router-dom';
import { upiApi, type PaymentIntent } from '../../api/upi';
import { QrCard } from '../../components/upi/UpiQrCard';
import { useModuleSettings } from '../../context/ModuleSettingsContext';
import { cn } from '../../lib/cn';

export function PartPaymentRecordPage() {
  const { t } = useTranslation(['partPayment', 'common']);
  const { t: tLoan } = useTranslation('loan');
  const { branchId } = useBranch();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const loanIdFromUrl = searchParams.get('loanId');
  const invoiceFromUrl = searchParams.get('invoiceNo');
  const [receiptNo, setReceiptNo] = useState(invoiceFromUrl ?? '');
  const [resolvedLoanId, setResolvedLoanId] = useState<number | null>(
    loanIdFromUrl ? Number(loanIdFromUrl) : null
  );
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [payDate, setPayDate] = useState(todayInIndia());

  useEffect(() => {
    const id = searchParams.get('loanId');
    const invoice = searchParams.get('invoiceNo');
    if (id) setResolvedLoanId(Number(id));
    if (invoice) setReceiptNo(invoice);
  }, [searchParams]);

  const loanId = resolvedLoanId ?? 0;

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

  useEffect(() => {
    if (loan?.invoiceNo) setReceiptNo(String(loan.invoiceNo));
  }, [loan?.invoiceNo]);

  const [choice, setChoice] = useState<'interest' | 'part' | 'close'>('interest');
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  const [intent, setIntent] = useState<PaymentIntent | null>(null);
  const { hasFeature } = useModuleSettings();

  const mutation = useMutation({
    mutationFn: (value: number) =>
      interestApi.addPartPayment(branchId, { loanId, amount: value, payDate }),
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

  async function handleFetch() {
    setLookupError(null);
    setResolvedLoanId(null);

    if (loanIdFromUrl && !receiptNo) {
      setResolvedLoanId(Number(loanIdFromUrl));
      return;
    }

    const invoice = Number(receiptNo);
    if (!invoice || Number.isNaN(invoice)) {
      setLookupError(t('record.not_found'));
      return;
    }

    try {
      const result = await loansApi.list(branchId, {
        page: 1,
        limit: 1,
        settlementStatus: 0,
        invoiceNo: invoice,
      });
      const found = result.items[0];
      if (!found) {
        setLookupError(t('record.not_found'));
        return;
      }
      setResolvedLoanId(found.id);
    } catch (e) {
      setLookupError((e as Error).message);
    }
  }

  const isOpen = loan?.settlementStatus === 0;
  const hasBankDeposit = (loan?.bankDeposits?.length ?? 0) > 0;
  const canPay = isOpen && !hasBankDeposit;
  const calc = interest?.calculation;
  const totalPayable = calc?.totalPayable ?? loan?.interestCalculation?.totalPayable ?? 0;
  const interestAmount = calc?.interestAmount ?? loan?.interestCalculation?.interestAmount ?? 0;
  const partPaymentTotal =
    calc?.partPaymentTotal ?? loan?.partPayments.reduce((sum, p) => sum + p.amount, 0) ?? 0;
  const amountToPay = calc?.netPayable ?? Math.max(0, totalPayable - partPaymentTotal);
  const totalMonths = calc?.totalMonths ?? loan?.interestCalculation?.totalMonths ?? null;

  const settlementRows: SettlementRow[] =
    loan && (loan.interestCalculation || calc)
      ? [
          { label: tLoan('detail.interest_amount'), value: interestAmount },
          { label: tLoan('detail.capital_interest'), value: totalPayable, emphasize: 'semibold' },
          { label: t('detail.amount_paid'), value: partPaymentTotal },
          { label: t('detail.amount_to_pay'), value: amountToPay, emphasize: 'due', borderTop: true },
          ...(totalMonths != null
            ? [{ label: tLoan('detail.total_months'), value: totalMonths, raw: true }]
            : []),
        ]
      : [];

  type Pay = 'interest' | 'part' | 'close';
  const principalLeft = (calc as { principalOutstanding?: number } | undefined)?.principalOutstanding ?? Math.max(0, (loan?.loanAmount ?? 0) - (loan?.partPayments ?? []).reduce((a, p) => a + ((p as { principalPart?: number }).principalPart ?? 0), 0));
  const interestDue = Math.max(0, Math.round(amountToPay - principalLeft));
  const receiving = choice === 'interest' ? interestDue : choice === 'close' ? amountToPay : Number(amount) || 0;
  const upiOn = hasFeature('upi');
  const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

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
        'rounded-xl border-2 p-3 text-left',
        choice === key ? 'border-[#C9952B] bg-[#FFFBF0]' : 'border-line bg-white hover:border-navy'
      )}
    >
      <span className="block font-bold text-ink">{title}</span>
      <span className="block text-xs text-ink-2">{hint}</span>
    </button>
  );

  return (
    <div>
      <PageHeader
        title={t('collect.title')}
        subtitle={loan ? `${tLoan('columns.receipt')} ${loan.invoiceNo} · ${loan.customer.name}` : t('record.subtitle')}
      />
      {(!loan || !loanIdFromUrl) && (
        <Card className="mb-5 max-w-xl">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void handleFetch();
            }}
          >
            <Field label={t('record.receipt_no')}>
              <Input value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} placeholder="e.g. 1001" />
            </Field>
            <Button type="submit" disabled={!receiptNo && !loanIdFromUrl}>
              {loanLoading ? t('record.fetching') : t('record.fetch')}
            </Button>
          </form>
          {lookupError && (
            <div className="mt-4">
              <Alert>{lookupError}</Alert>
            </div>
          )}
        </Card>
      )}

      {loanError && <Alert>{(loanError as Error).message}</Alert>}
      {loanLoading && loanId > 0 && <p className="text-sm/6 text-zinc-500">{t('common:loading')}</p>}

      {loan && (
        <>
          {!isOpen && (
            <div className="mb-5">
              <Alert>{t('record.closed_loan')}</Alert>
            </div>
          )}
          {hasBankDeposit && (
            <div className="mb-5">
              <Alert>{t('record.bank_deposit')}</Alert>
            </div>
          )}

          {canPay && (
            <div className="mb-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
              <div className="min-w-0 space-y-5">
                <Card>
                  <h2 className="m-0 text-lg font-bold text-ink">{t('collect.what')}</h2>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3" role="radiogroup">
                    {choiceCard('interest', t('collect.interest_only'), t('collect.interest_hint', { amount: inr(interestDue) }))}
                    {choiceCard('part', t('collect.part'), t('collect.part_hint'))}
                    {choiceCard('close', t('collect.close'), t('collect.close_hint', { amount: inr(amountToPay) }))}
                  </div>
                  {choice === 'part' && (
                    <Field label={t('fields.amount')} className="mt-4 max-w-xs">
                      <Input type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="part-amount" />
                    </Field>
                  )}
                  {choice === 'close' && (
                    <p className="mt-4 text-sm text-ink-2">
                      {t('collect.close_note')}{' '}
                      <Link to={`/loans/${loan.id}/close`} className="font-semibold text-[#8A6100] underline">
                        {t('collect.open_close')}
                      </Link>
                    </p>
                  )}
                </Card>

                {choice !== 'close' && (
                  <Card>
                    <h2 className="m-0 text-lg font-bold text-ink">{t('collect.how')}</h2>
                    <div className="mt-3 inline-flex rounded-[10px] bg-page p-1" role="tablist">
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
                          <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
                        </Field>
                        <p className="text-sm text-ink-2">{t('collect.cash_note')}</p>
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
                          <Button
                            type="button"
                            disabled={receiving <= 0 || makeQr.isPending}
                            onClick={() => makeQr.mutate()}
                            data-testid="show-qr"
                          >
                            {t('collect.show_qr', { amount: inr(receiving) })}
                          </Button>
                        )}
                        {makeQr.error && <p className="mt-2 text-sm text-red-700">{(makeQr.error as Error).message}</p>}
                      </div>
                    )}
                  </Card>
                )}
              </div>

              <Card data-testid="pay-summary">
                <h2 className="m-0 mb-2 text-lg font-bold text-ink">{t('collect.summary')}</h2>
                <dl className="space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-ink-2">{t('collect.interest_due', { months: totalMonths ?? '—' })}</dt>
                    <dd className="font-semibold tabular-nums">{inr(interestDue)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-2">{t('collect.to_close')}</dt>
                    <dd className="font-semibold tabular-nums">{inr(amountToPay)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-2">{t('collect.method')}</dt>
                    <dd className="font-semibold">{choice === 'close' ? '—' : t(`collect.method_${method}`)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-line pt-2 text-base">
                    <dt className="font-bold text-ink">{t('collect.receiving')}</dt>
                    <dd className="font-bold tabular-nums" data-testid="receiving">{inr(receiving)}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-ink-2">{t('collect.whatsapp_note')}</p>
                {choice === 'close' ? (
                  <Link to={`/loans/${loan.id}/close`} className="mt-3 flex min-h-11 items-center justify-center rounded-[10px] bg-gold text-sm font-semibold text-navy no-underline hover:no-underline">
                    {t('collect.open_close')}
                  </Link>
                ) : method === 'cash' ? (
                  <Button
                    type="button"
                    className="mt-3 w-full bg-gold text-navy hover:bg-[#d9a93c]"
                    disabled={receiving <= 0 || mutation.isPending}
                    onClick={() => mutation.mutate(receiving)}
                    data-testid="confirm-payment"
                  >
                    {t('collect.confirm', { amount: inr(receiving) })}
                  </Button>
                ) : null}
                {mutation.isSuccess && <p className="mt-2 text-sm font-semibold text-[#1E7A44]">{t('collect.saved')}</p>}
                {mutation.error && <p className="mt-2 text-sm text-red-700">{(mutation.error as Error).message}</p>}
                <Link to={`/loans/${loan.id}`} className="mt-2 flex min-h-10 items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink no-underline hover:no-underline">
                  {t('collect.back_to_loan')}
                </Link>
              </Card>
            </div>
          )}

          <LoanRecordSummary loan={loan} settlementTitle={t('detail.interest')} settlementRows={settlementRows} showPartPayments />
        </>
      )}
    </div>
  );
}
