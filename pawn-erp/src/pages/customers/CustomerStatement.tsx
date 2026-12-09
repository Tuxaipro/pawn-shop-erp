import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { customersApi, type StatementEvent } from '../../api/customers';
import { useBranch } from '../../context/BranchContext';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Input';
import { formatDateIN } from '../../lib/formatDate';
import { todayInIndia } from '../../lib/todayIndia';
import { describeStatementEvent, downloadStatementCsv, inr, printStatement } from '../../lib/statementExport';

/** Statement of account for one customer: money events across all loans in the current branch. */
export function CustomerStatement({ customerId }: { customerId: number }) {
  const { t } = useTranslation('customer');
  const { branchId } = useBranch();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayInIndia());

  const { data, isLoading, error } = useQuery({
    queryKey: ['customers', customerId, 'statement', branchId, from, to],
    queryFn: () => customersApi.statement(customerId, branchId, { from: from || undefined, to: to || undefined }),
  });

  const describe = (e: StatementEvent) => describeStatementEvent(t, e);

  const outstanding = data?.openLoans.reduce((a, l) => a + l.payableToday, 0) ?? 0;

  return (
    <Card className="p-0" data-testid="customer-statement">
      <div className="px-5 pt-[18px]">
        <CardTitle
          actions={
            data && (
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => downloadStatementCsv(t, data)}>
                  {t('statement.csv')}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => printStatement(t, data)}>
                  {t('statement.print')}
                </Button>
              </div>
            )
          }
        >
          {t('statement.title')}
        </CardTitle>
        <p className="m-0 mt-1 text-sm text-ink-2">{t('statement.subtitle')}</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label={t('statement.from')} className="w-44">
            <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t('statement.to')} className="w-44">
            <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <p className="m-0 pb-2 text-xs text-ink-2">{t('statement.from_hint')}</p>
        </div>
      </div>

      {isLoading && <p className="px-5 py-4 text-sm text-ink-2">{t('statement.loading')}</p>}
      {error && <p className="px-5 py-4 text-sm text-red-600">{(error as Error).message}</p>}

      {data && (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                  <th className="px-5 py-2.5">{t('statement.col_date')}</th>
                  <th className="px-3 py-2.5">{t('statement.col_receipt')}</th>
                  <th className="px-3 py-2.5">{t('statement.col_description')}</th>
                  <th className="px-3 py-2.5 text-right">{t('statement.col_debit')}</th>
                  <th className="px-3 py-2.5 text-right">{t('statement.col_credit')}</th>
                  <th className="px-5 py-2.5 text-right">{t('statement.col_balance')}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-line bg-row font-semibold">
                  <td className="px-5 py-2">{formatDateIN(data.from)}</td>
                  <td />
                  <td className="px-3 py-2">{t('statement.opening')}</td>
                  <td />
                  <td />
                  <td className="px-5 py-2 text-right tabular-nums">{inr(data.openingBalance)}</td>
                </tr>
                {data.events.map((e, i) => (
                  <tr key={`${e.loanId}-${e.type}-${i}`} className="border-b border-line">
                    <td className="whitespace-nowrap px-5 py-2">{formatDateIN(e.date)}</td>
                    <td className="px-3 py-2 tabular-nums">
                      <Link to={`/loans/${e.loanId}`} className="font-semibold text-[#8A6100] underline">
                        {e.invoiceNo}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{describe(e)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{e.debit ? inr(e.debit) : ''}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{e.credit ? inr(e.credit) : ''}</td>
                    <td className="px-5 py-2 text-right tabular-nums">{inr(e.balance)}</td>
                  </tr>
                ))}
                {data.events.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-6 text-center text-ink-2">
                      {t('statement.empty')}
                    </td>
                  </tr>
                )}
                <tr className="bg-row font-bold">
                  <td className="px-5 py-2">{formatDateIN(data.to)}</td>
                  <td />
                  <td className="px-3 py-2">{t('statement.closing')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{inr(data.totals.totalDebit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{inr(data.totals.totalCredit)}</td>
                  <td className="px-5 py-2 text-right tabular-nums">{inr(data.closingBalance)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="m-0 px-5 pt-2 text-xs text-ink-2">{t('statement.legend')}</p>

          <div className="grid gap-5 px-5 py-4 lg:grid-cols-2">
            <div>
              <h3 className="m-0 mb-2 text-base font-bold text-ink">{t('statement.summary_title')}</h3>
              <dl className="space-y-1.5 text-sm">
                <SumRow k={t('statement.borrowed')} v={inr(data.totals.borrowed)} />
                <SumRow k={t('statement.repaid')} v={inr(data.totals.repaid)} />
                <SumRow k={t('statement.principal_repaid')} v={inr(data.totals.principalRepaid)} />
                <SumRow k={t('statement.interest_paid')} v={inr(data.totals.interestPaid)} />
                {data.totals.fees > 0 && <SumRow k={t('statement.fees')} v={inr(data.totals.fees)} />}
                {data.totals.refunded > 0 && <SumRow k={t('statement.refunded')} v={inr(data.totals.refunded)} />}
              </dl>
            </div>
            <div>
              <h3 className="m-0 mb-2 text-base font-bold text-ink">
                {t('statement.open_title')} ({formatDateIN(data.asOf)})
              </h3>
              {data.openLoans.length === 0 ? (
                <p className="m-0 text-sm text-ink-2">{t('statement.open_none')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs font-bold text-ink-2">
                      <th className="py-1.5 pr-2">{t('statement.col_receipt')}</th>
                      <th className="py-1.5 pr-2">{t('statement.due_date')}</th>
                      <th className="py-1.5 pr-2 text-right">{t('statement.principal')}</th>
                      <th className="py-1.5 pr-2 text-right">{t('statement.interest_due')}</th>
                      <th className="py-1.5 text-right">{t('statement.payable')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.openLoans.map((l) => (
                      <tr key={l.loanId} className="border-b border-line">
                        <td className="py-1.5 pr-2 tabular-nums">
                          <Link to={`/loans/${l.loanId}`} className="font-semibold text-[#8A6100] underline">
                            {l.invoiceNo}
                          </Link>
                        </td>
                        <td className="py-1.5 pr-2">{formatDateIN(l.dueDate)}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{inr(l.principal)}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{inr(l.interestDue)}</td>
                        <td className="py-1.5 text-right tabular-nums">{inr(l.payableToday)}</td>
                      </tr>
                    ))}
                    <tr className="font-bold">
                      <td className="py-1.5 pr-2" colSpan={4}>
                        {t('statement.outstanding_total')}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{inr(outstanding)}</td>
                    </tr>
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

function SumRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-2">{k}</dt>
      <dd className="m-0 text-right font-semibold tabular-nums">{v}</dd>
    </div>
  );
}
