import { Link, Outlet } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { useTranslation } from 'react-i18next';
import { BankLoanNav } from '../../components/bank-loans/BankLoanNav';
import { PageHeader } from '../../components/PageHeader';

export function BankLoanLayout() {
  const { t } = useTranslation('bankLoan');

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Link to="/bank-loans/batch" className="no-underline hover:no-underline">
            <Button className="bg-gold text-navy hover:bg-[#d9a93c]">+ {t('nav.batch')}</Button>
          </Link>
        }
      />
      <BankLoanNav />
      <Outlet />
    </div>
  );
}
