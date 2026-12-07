import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { loansApi } from '../../api/loans';
import { useBranch } from '../../context/BranchContext';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Open loans whose debt has grown close to the gold value at today's rate. */
export function AtRiskLoansPage() {
  const { t } = useTranslation('loan');
  const { branchId } = useBranch();
  const { data, isLoading } = useQuery({
    queryKey: ['loans', 'at-risk', branchId],
    queryFn: () => loansApi.atRisk(branchId),
  });

  return (
    <div>
      <PageHeader title={t('at_risk.title')} subtitle={t('at_risk.subtitle', { pct: data?.threshold ?? 90 })} />
      {isLoading ? (
        <p className="text-sm text-zinc-500">{t('loading')}</p>
      ) : !data?.rateAvailable ? (
        <p className="text-sm text-amber-800">
          {t('at_risk.no_rate')}{' '}
          <Link to="/masters/rates" className="underline">
            {t('valuation.enter_rate')}
          </Link>
        </p>
      ) : data.items.length === 0 ? (
        <p className="text-sm text-zinc-500">{t('at_risk.none')}</p>
      ) : (
        <TableCard>
          <DataTable>
            <THead>
              <tr>
                <TH>{t('columns.receipt')}</TH>
                <TH>{t('columns.customer')}</TH>
                <TH>{t('at_risk.owed')}</TH>
                <TH>{t('at_risk.value_today')}</TH>
                <TH>{t('valuation.ltv')}</TH>
                <TH>{t('columns.renewal')}</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((r) => (
                <tr key={r.loanId}>
                  <TD>
                    <Link to={`/loans/${r.loanId}`} className="font-medium text-zinc-950">
                      #{r.invoiceNo}
                    </Link>
                  </TD>
                  <TD>
                    {r.customerName}
                    <span className="block text-xs text-zinc-500">{r.mobileNo}</span>
                  </TD>
                  <TD className="tabular-nums">{inr(r.owed)}</TD>
                  <TD className="tabular-nums">{inr(r.currentValue)}</TD>
                  <TD className="font-semibold text-red-700 tabular-nums">{r.ltvPercent.toFixed(1)}%</TD>
                  <TD>{r.renewalDate}</TD>
                </tr>
              ))}
            </TBody>
          </DataTable>
        </TableCard>
      )}
    </div>
  );
}
