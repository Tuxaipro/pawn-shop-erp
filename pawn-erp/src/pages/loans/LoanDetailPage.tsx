import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { upiApi } from '../../api/upi';
import { Alert } from '../../components/ui/Alert';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { loansApi, type LoanDetail } from '../../api/loans';
import { useBranch } from '../../context/BranchContext';
import { useModuleSettings } from '../../context/ModuleSettingsContext';
import { LoanItemQr } from '../../components/LoanItemQr';
import { LoanPacketCard } from '../../components/vault/LoanPacketCard';
import { LoanRelatedTabs } from '../../components/loans/LoanRelatedTabs';
import { formatAmountInWords } from '../../lib/amountInWords';
import { formatLoanConditionText } from '../../lib/loanConditionText';
import { formatDateIN } from '../../lib/formatDate';
import { localizedCommodity, localizedItemNames } from '../../lib/localizedItem';
import { cn } from '../../lib/cn';
import { PageHeader } from '../../components/PageHeader';
import { RiskBadge, RiskPanel } from '../../components/RiskBadge';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { ItemPhotoCell } from '../../components/loans/ItemPhotoCell';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';

function statusLabel(loan: LoanDetail, t: (key: string) => string) {
  const key = loan.settlementStatusLabel as 'open' | 'closed' | 'renewed';
  return t(`settlement.${key}`);
}

function billSettledLabel(isBillSettled: number, t: (key: string) => string) {
  if (isBillSettled === 1) return t('detail.bill_with_receipt');
  if (isBillSettled === 2) return t('detail.bill_without_receipt');
  return '—';
}

function formatMoney(value: number) {
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const btnGold =
  'inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-gold bg-gold px-3.5 text-sm font-semibold text-navy no-underline hover:no-underline hover:bg-[#d9a93c]';

const btn =
  'inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-navy bg-white px-3.5 text-sm font-semibold text-ink no-underline hover:no-underline hover:bg-page';


export function LoanDetailPage() {
  const { t, i18n } = useTranslation(['loan', 'common']);
  const { branchId } = useBranch();
  const { qrCodesEnabled, modules } = useModuleSettings();
  const hasModule = (m: keyof typeof modules) => !!modules[m];
  const { id } = useParams<{ id: string }>();
  const loanId = Number(id);

  const { data: loan, isLoading, error } = useQuery({
    queryKey: ['loans', branchId, loanId],
    queryFn: () => loansApi.get(loanId, branchId),
    enabled: !Number.isNaN(loanId),
  });

  if (isLoading) return <p className="text-sm/6 text-zinc-500">{t('loading')}</p>;
  if (error || !loan) return <p className="text-red-600">{(error as Error)?.message ?? t('not_found')}</p>;

  const conditionText = formatLoanConditionText(loan, t);
  const showGoldNet = loan.commodityTypeCode === 'gold' && loan.netWeightGold > 0;
  const showSilverNet = loan.commodityTypeCode === 'silver' && loan.netWeightSilver > 0;
  const breakdown = loan.settlementBreakdown;
  const calc = loan.interestCalculation;
  const partPaymentTotal =
    calc?.partPaymentTotal ?? loan.partPayments.reduce((sum, p) => sum + p.amount, 0);
  const amountToPay =
    calc?.netPayable ??
    (calc ? Math.max(0, calc.totalPayable - partPaymentTotal) : 0);
  const isOpen = loan.settlementStatus === 0;
  const perms = loan.permissions;

  return (
    <div>
      <PageHeader
        title={`${t('columns.receipt')} ${loan.invoiceNo} · ${loan.customer.name}`}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{t('detail.pledged_on', { date: formatDateIN(loan.loanDate) })}</span>
            <Badge variant={loan.settlementStatusLabel as 'open' | 'closed' | 'renewed'}>
              {statusLabel(loan, t)}
            </Badge>
            {loan.atBank && <Badge variant="blue">{t('detail.at_bank', { bank: loan.atBank })}</Badge>}
            {loan.valuation?.ltvOverride && <Badge variant="danger">{t('detail.above_limit')}</Badge>}
            {isOpen && loan.risk && <RiskBadge score={loan.risk.riskScore} level={loan.risk.riskLevel} reasons={loan.risk.riskReasons} />}
          </span>
        }
        aside={
          qrCodesEnabled && loan.qrCode ? (
            <LoanItemQr value={loan.qrCode} size={72} className="shrink-0" />
          ) : undefined
        }
        actions={
          <div className="flex flex-wrap items-center gap-2" data-testid="loan-actions">
            {isOpen && perms?.canPartialPay && !loan.bankDepositStatus && (
              <Link to={`/part-payments/record?loanId=${loan.id}`} className={btnGold}>
                {t('detail.act_collect')} <kbd className="text-[11px]">F3</kbd>
              </Link>
            )}
            {isOpen && perms?.canRenew && (
              <Link to={`/renewals/record?loanId=${loan.id}`} className={btn}>
                {t('detail.act_renew')} <kbd className="text-[11px]">F4</kbd>
              </Link>
            )}
            {isOpen && perms?.canClose && (
              <Link to={`/loans/${loan.id}/close`} className={btn}>
                {t('detail.act_close')} <kbd className="text-[11px]">F5</kbd>
              </Link>
            )}
            {isOpen && perms?.canBankLoan && hasModule('bankLoans') && (
              <Link to={`/bank-loans/record?loanId=${loan.id}`} className={btn}>
                {t('detail.act_repledge')}
              </Link>
            )}
            <a href={`/loans/${loan.id}/print`} target="_blank" rel="noopener noreferrer" className="px-2 text-sm font-semibold text-[#8A6100] hover:underline">
              {t('detail.print')}
            </a>
            {isOpen && (
              <Link to={`/loans/${loan.id}/edit`} className="px-2 text-sm font-semibold text-ink-2 hover:underline">
                {t('detail.edit')}
              </Link>
            )}
          </div>
        }
      />

      {loan.awaitingRelease && (
        <ReleaseBanner loanId={loan.id} branchId={branchId} />
      )}

      {loan.loanHistory.length > 0 && (
        <TableCard className="mb-6">
          <div className="border-b border-zinc-950/5 px-6 py-4">
            <CardTitle>{t('detail.loan_history')}</CardTitle>
          </div>
          <DataTable>
            <THead>
              <tr>
                <TH>{t('detail.sl_no')}</TH>
                <TH>{t('detail.history_paid')}</TH>
                <TH>{t('detail.history_topup')}</TH>
                <TH>{t('detail.history_date')}</TH>
              </tr>
            </THead>
            <TBody>
              {loan.loanHistory.map((entry, index) => (
                <tr key={entry.loanId}>
                  <TD>{index + 1}</TD>
                  <TD className="font-medium">{formatMoney(entry.paidAmount)}</TD>
                  <TD className="font-medium">{formatMoney(entry.topUpAmount)}</TD>
                  <TD>{formatDateIN(entry.settledDate)}</TD>
                </tr>
              ))}
            </TBody>
          </DataTable>
        </TableCard>
      )}

      <div className="mb-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <div className="min-w-0 space-y-5">
        {calc ? (
          <Card data-testid="amount-due">
            <CardTitle>{t('detail.amount_due_today')}</CardTitle>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.interest_amount')}</dt>
                <dd className="font-semibold text-zinc-950">{formatMoney(calc.interestAmount)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.capital_interest')}</dt>
                <dd className="font-semibold text-zinc-950">{formatMoney(calc.totalPayable)}</dd>
              </div>
              {!!calc.penalInterest && calc.penalInterest > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('detail.penal_interest')}</dt>
                  <dd className="font-medium text-red-700">{formatMoney(calc.penalInterest)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.amount_paid')}</dt>
                <dd className="font-medium">{formatMoney(partPaymentTotal)}</dd>
              </div>
              {!!calc.advanceInterestCredit && calc.advanceInterestCredit > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('detail.advance_credit')}</dt>
                  <dd className="font-medium">− {formatMoney(calc.advanceInterestCredit)}</dd>
                </div>
              )}
              {calc.method === 'reducing' && calc.principalOutstanding != null && (
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('detail.principal_outstanding')}</dt>
                  <dd className="font-medium">{formatMoney(calc.principalOutstanding)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4 border-t border-zinc-200 pt-2">
                <dt className="font-medium text-zinc-700">{t('detail.amount_to_pay')}</dt>
                <dd className="text-lg font-semibold text-emerald-700">{formatMoney(amountToPay)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.total_months')}</dt>
                <dd className="font-medium">{calc.totalMonths}</dd>
              </div>
              <div className="text-xs text-zinc-500">{calc.dateBreakdown}</div>
            </dl>
          </Card>
        ) : breakdown ? (
          <Card className="bg-zinc-50">
            <CardTitle>{t('detail.settlement_summary')}</CardTitle>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.interest_amount')}</dt>
                <dd className="font-medium">{formatMoney(breakdown.interestAmount)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.total_months')}</dt>
                <dd className="font-medium">{breakdown.totalMonths}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.total_payable')}</dt>
                <dd className="font-semibold">{formatMoney(breakdown.totalPayable)}</dd>
              </div>
              {breakdown.discount > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('detail.discount')}</dt>
                  <dd className="font-medium text-emerald-700">{formatMoney(breakdown.discount)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4 border-t border-zinc-200 pt-2">
                <dt className="font-medium text-zinc-700">{t('detail.net_payable')}</dt>
                <dd className="text-lg font-semibold text-emerald-700">{formatMoney(breakdown.netPayable)}</dd>
              </div>
              {loan.settlementStatus === 2 && breakdown.topUpAmount > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('detail.renewal_topup')}</dt>
                  <dd className="font-medium">{formatMoney(breakdown.topUpAmount)}</dd>
                </div>
              )}
              {(loan.isBillSettled === 1 || loan.isBillSettled === 2) && (
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('detail.bill_settled')}</dt>
                  <dd className="font-medium">{billSettledLabel(loan.isBillSettled, t)}</dd>
                </div>
              )}
              {loan.loanSettledDate && (
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('detail.settled_date')}</dt>
                  <dd className="font-medium">{formatDateIN(loan.loanSettledDate)}</dd>
                </div>
              )}
            </dl>
          </Card>
        ) : !isOpen && loan.settledAmount > 0 ? (
          <Card className="bg-zinc-50">
            <CardTitle>{t('detail.settlement_summary')}</CardTitle>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.settled_amount')}</dt>
                <dd className="font-semibold">{formatMoney(loan.settledAmount)}</dd>
              </div>
              {loan.loanSettledDate && (
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('detail.settled_date')}</dt>
                  <dd className="font-medium">{formatDateIN(loan.loanSettledDate)}</dd>
                </div>
              )}
              {(loan.isBillSettled === 1 || loan.isBillSettled === 2) && (
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('detail.bill_settled')}</dt>
                  <dd className="font-medium">{billSettledLabel(loan.isBillSettled, t)}</dd>
                </div>
              )}
            </dl>
          </Card>
        ) : (
          <Card className="bg-zinc-50">
            <CardTitle>{t('detail.interest_today')}</CardTitle>
            <p className="mt-4 text-sm text-zinc-500">—</p>
          </Card>
        )}
      <TableCard>
        <div className="border-b border-zinc-950/5 px-6 py-4">
          <CardTitle>{t('sections.collateral')}</CardTitle>
        </div>
        <DataTable>
          <THead>
            <tr>
              <TH>{t('detail.sl_no')}</TH>
              <TH>{t('collateral.sub_category')}</TH>
              <TH>{t('collateral.item')}</TH>
              <TH>{t('collateral.purity')}</TH>
              <TH>{t('collateral.qty')}</TH>
              <TH>{t('collateral.gross_wt')}</TH>
              <TH>{t('collateral.stone_wt')}</TH>
              <TH>{t('collateral.wastage_wt')}</TH>
              <TH>{t('collateral.net_wt')}</TH>
              <TH>{t('detail.value')}</TH>
              <TH>{t('detail.photo')}</TH>
            </tr>
          </THead>
          <TBody>
            {loan.items.map((item, index) => {
              const names = localizedItemNames(item, i18n.language);
              return (
                <tr key={item.id}>
                  <TD>{index + 1}</TD>
                  <TD>{names.subCategory}</TD>
                  <TD>{names.item}</TD>
                  <TD>
                    {loan.commodityTypeCode === 'silver'
                      ? t('collateral.purity_na')
                      : names.purity}
                  </TD>
                  <TD>{item.noOfItems}</TD>
                  <TD className="tabular-nums">{item.grossWeight?.toFixed(3)}</TD>
                  <TD className="tabular-nums">{item.stoneWeight?.toFixed(3)}</TD>
                  <TD className="tabular-nums">{item.wastageWeight?.toFixed(3)}</TD>
                  <TD className="font-medium tabular-nums">{item.netWeight.toFixed(3)}</TD>
                  <TD className="tabular-nums">{item.itemValue != null ? formatMoney(item.itemValue) : '—'}</TD>
                  <TD>
                    <ItemPhotoCell loanId={loan.id} itemId={item.id} photoUrl={item.photoUrl} canEdit={isOpen} />
                  </TD>
                </tr>
              );
            })}
          </TBody>
        </DataTable>
      </TableCard>

          <LoanRelatedTabs loan={loan} />
      <Card>
        <CardTitle>{t('detail.condition')}</CardTitle>
        <p className="mt-3 text-sm font-semibold text-fuchsia-700">{conditionText}</p>
      </Card>

        </div>
        <div className="space-y-5">
        <Card>
          <CardTitle>{t('detail.customer')}</CardTitle>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="shrink-0 text-zinc-500">{t('detail.name')}</dt>
              <dd className="text-right font-medium">{loan.customer.name}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="shrink-0 text-zinc-500">{t('detail.customer_id')}</dt>
              <dd className="font-medium">#{loan.customer.customerId}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="shrink-0 text-zinc-500">{t('detail.father_husband')}</dt>
              <dd className="text-right font-medium">{loan.customer.fatherHusbandName}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500">{t('detail.mobile')}</dt>
              <dd className="font-medium">{loan.customer.mobileNo || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="shrink-0 text-zinc-500">{t('detail.address')}</dt>
              <dd className="text-right font-medium">{loan.customer.address1}</dd>
            </div>
          </dl>
          <Link
            to={`/customers/${loan.customer.id}`}
            className="mt-3 flex min-h-10 items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink no-underline hover:bg-navy hover:text-white hover:no-underline"
          >
            {t('detail.open_profile')}
          </Link>
        </Card>

        <Card>
          <CardTitle>{t('detail.loan')}</CardTitle>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500">{t('fields.loan_date')}</dt>
              <dd className="font-medium">{formatDateIN(loan.loanDate)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500">{t('detail.renewal')}</dt>
              <dd className="font-medium">{formatDateIN(loan.renewalDate)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500">{t('detail.amount')}</dt>
              <dd className="font-semibold text-zinc-900">{formatMoney(loan.loanAmount)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500">{t('detail.interest')}</dt>
              <dd className="font-medium">
                {loan.interest}%{' '}
                <span className="text-zinc-500">
                  · {t(loan.interestTerms?.method === 'reducing' ? 'detail.method_reducing' : 'detail.method_flat')}
                </span>
              </dd>
            </div>
            {loan.interestTerms?.advanceInterestAmount > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.advance_interest', { n: loan.interestTerms.advanceInterestMonths })}</dt>
                <dd className="font-medium">
                  {formatMoney(loan.interestTerms.advanceInterestAmount)}
                  <span className="block text-xs text-zinc-500">
                    {t('detail.paid_out', { amount: formatMoney(loan.interestTerms.amountPaidOut) })}
                  </span>
                </dd>
              </div>
            )}
            {loan.interestTerms?.penalRatePerMonth > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('detail.penal_rate')}</dt>
                <dd className="font-medium">{loan.interestTerms.penalRatePerMonth}% / {t('detail.month')}</dd>
              </div>
            )}
            {(loan.interestTerms?.renewalFee ?? 0) > 0 && (
              <div className="flex justify-between gap-4" data-testid="loan-renewal-fee">
                <dt className="text-zinc-500">{t('renewal:renew.fee')}</dt>
                <dd className="font-medium">{formatMoney(loan.interestTerms.renewalFee ?? 0)}</dd>
              </div>
            )}
            {loan.valuation?.marketValue != null && (
              <>
                <div className="flex justify-between gap-4 border-t border-zinc-100 pt-2">
                  <dt className="text-zinc-500">{t('valuation.market_value')}</dt>
                  <dd className="font-medium">{formatMoney(loan.valuation.marketValue)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{t('valuation.ltv')}</dt>
                  <dd className={cn('font-medium', loan.valuation.ltvOverride && 'text-red-700')}>
                    {loan.valuation.ltvPercent}% / {loan.valuation.ltvCapPercent}%
                  </dd>
                </div>
                {loan.valuation.ltvOverrideReason && (
                  <p className="text-xs text-zinc-500">{t('detail.override_reason', { reason: loan.valuation.ltvOverrideReason })}</p>
                )}
              </>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500">{t('fields.commodity')}</dt>
              <dd className="font-medium">
                {localizedCommodity(loan.commodityTypeCode, loan.commodityTypeLabel, i18n.language)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500">{t('fields.customer_type')}</dt>
              <dd className="font-medium">{loan.loanCustomerTypeLabel}</dd>
            </div>
            {showGoldNet && (
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('fields.gold_net_wt')}</dt>
                <dd className="font-medium">{loan.netWeightGold}</dd>
              </div>
            )}
            {showSilverNet && (
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">{t('fields.silver_net_wt')}</dt>
                <dd className="font-medium">{loan.netWeightSilver}</dd>
              </div>
            )}
            {loan.loanAmountWords && (
              <div className="border-t border-zinc-100 pt-2">
                <dt className="text-zinc-500">{t('fields.amount_words')}</dt>
                <dd className="mt-1 font-medium">{formatAmountInWords(loan.loanAmountWords)}</dd>
              </div>
            )}
          </dl>
        </Card>

          {loan.packet && <LoanPacketCard loan={loan} />}
          {isOpen && loan.risk && (
            <RiskPanel score={loan.risk.riskScore} level={loan.risk.riskLevel} reasons={loan.risk.riskReasons} scoredOn={loan.risk.riskScoredOn} />
          )}
          <Card>
            <CardTitle>{t('detail.bank')}</CardTitle>
            <p className="mt-3 text-sm text-ink-2">
              {loan.atBank ? t('detail.bank_at', { bank: loan.atBank }) : t('detail.bank_none')}
            </p>
          </Card>
        </div>
      </div>

      <Link to="/loans" className="text-sm/6 font-medium text-ink-2 no-underline hover:text-ink hover:underline">
        ← {t('detail.back')}
      </Link>
    </div>
  );
}


/** Paid by UPI on the portal: hand over the gold after checking ID and scanning the packet. */
function ReleaseBanner({ loanId, branchId }: { loanId: number; branchId: number }) {
  const { t } = useTranslation('upi');
  const queryClient = useQueryClient();
  const release = useMutation({
    mutationFn: () => upiApi.release(loanId, branchId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['loans'] }),
  });
  return (
    <div className="mb-6">
      <Alert variant="info">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>{t('awaiting_release')}</span>
          <Button onClick={() => release.mutate()} disabled={release.isPending}>
            {t('mark_released')}
          </Button>
        </div>
      </Alert>
    </div>
  );
}
