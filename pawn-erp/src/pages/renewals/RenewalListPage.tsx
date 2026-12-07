import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { renewalsApi } from '../../api/modules';
import { useBranch } from '../../context/BranchContext';
import { formatDateIN } from '../../lib/formatDate';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { inr } from '../../components/counter/CounterSummary';

const act = 'rounded-lg px-2.5 py-1.5 text-sm font-semibold no-underline hover:no-underline';

/** Pledges past their renew-by date or marked as default, with the counter actions on each row. */
export function RenewalListPage() {
  const { t } = useTranslation(['renewal', 'loan', 'common']);
  const { branchId } = useBranch();
  const { data, isLoading } = useQuery({
    queryKey: ['renewals', 'defaults', branchId],
    queryFn: () => renewalsApi.defaults(branchId),
  });

  const items = data?.items ?? [];

  if (isLoading) return <p className="text-sm text-ink-2">{t('common:loading')}</p>;

  if (items.length === 0) {
    return (
      <Card className="flex flex-col items-center px-6 py-12 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E3F2E9] text-[#1E5E38]" aria-hidden="true">
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="m5 12 5 5L20 7" /></svg>
        </span>
        <h2 className="mt-3 mb-0 text-lg font-bold text-ink">{t('list.empty_title')}</h2>
        <p className="mt-1 mb-0 max-w-md text-sm text-ink-2">{t('list.empty')}</p>
      </Card>
    );
  }

  return (
    <TableCard>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="m-0 text-lg font-bold text-ink">{t('list.title')}</h2>
        <Badge variant="red">{t('list.count', { count: items.length })}</Badge>
      </div>
      <DataTable>
        <THead>
          <tr>
            <TH>{t('loan:columns.receipt')}</TH>
            <TH>{t('loan:columns.customer')}</TH>
            <TH>{t('loan:columns.renewal')}</TH>
            <TH>{t('loan:columns.amount')}</TH>
            <TH>{t('loan:columns.status')}</TH>
            <TH />
          </tr>
        </THead>
        <TBody>
          {items.map((row) => (
            <tr key={row.id}>
              <TD>
                <Link to={`/loans/${row.id}`} className="font-semibold text-ink tabular-nums">
                  #{row.invoiceNo}
                </Link>
              </TD>
              <TD className="font-medium">{row.customerName}</TD>
              <TD className="tabular-nums">{formatDateIN(row.renewalDate)}</TD>
              <TD className="font-semibold tabular-nums">{inr(row.loanAmount)}</TD>
              <TD>
                {row.defaultStatus ? (
                  <Badge variant="red">{t('list.default')}</Badge>
                ) : row.isOverdue ? (
                  <Badge variant="amber">{t('list.overdue')}</Badge>
                ) : (
                  <Badge variant="green">{t('list.open')}</Badge>
                )}
              </TD>
              <TD>
                <div className="flex justify-end gap-1">
                  <Link to={`/part-payments/record?loanId=${row.id}`} className={`${act} text-ink-2 hover:bg-page`}>
                    {t('list.collect')}
                  </Link>
                  <Link to={`/renewals/record?loanId=${row.id}`} className={`${act} border border-navy text-ink hover:bg-page`}>
                    {t('list.renew')}
                  </Link>
                  <Link to={`/renewals/close?loanId=${row.id}`} className={`${act} bg-gold text-navy hover:bg-[#d9a838]`}>
                    {t('list.close')}
                  </Link>
                </div>
              </TD>
            </tr>
          ))}
        </TBody>
      </DataTable>
    </TableCard>
  );
}
