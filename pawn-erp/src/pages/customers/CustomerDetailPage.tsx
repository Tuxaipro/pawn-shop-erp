import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AadhaarReveal } from '../../components/customers/AadhaarReveal';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { customersApi } from '../../api/customers';
import { CustomerActivityTimeline } from '../../components/customers/CustomerActivityTimeline';
import { PageHeader } from '../../components/PageHeader';
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
import { loansApi } from '../../api/loans';
import { useBranch } from '../../context/BranchContext';
import { todayInIndia } from '../../lib/todayIndia';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { formatDateIN, formatDateTimeIN } from '../../lib/formatDate';
import { CustomerStatement } from './CustomerStatement';

export function CustomerDetailPage() {
  const { t } = useTranslation(['customer', 'common']);
  const { t: tLoan } = useTranslation('loan');
  const { id } = useParams<{ id: string }>();
  const customerId = Number(id);
  const [tab, setTab] = useState<'activity' | 'statement'>('activity');

  const { data: customer, isLoading, error } = useQuery({
    queryKey: ['customers', customerId],
    queryFn: () => customersApi.get(customerId),
    enabled: !Number.isNaN(customerId),
  });
  const { branchId } = useBranch();
  const { data: loansData } = useQuery({
    queryKey: ['loans', 'customer', branchId, customerId],
    queryFn: () => loansApi.list(branchId, { customerId, settlementStatus: 2, limit: 50, page: 1 }),
    enabled: !Number.isNaN(customerId),
  });

  if (isLoading) return <p className="text-sm/6 text-zinc-500">{t('common:loading')}</p>;
  if (error || !customer) return <p className="text-red-600">{(error as Error)?.message ?? 'Not found'}</p>;

  const loans = loansData?.items ?? [];
  const open = loans.filter((l) => l.settlementStatus === 0);
  const openAmount = open.reduce((a, l) => a + l.loanAmount, 0);
  const goldPledged = open.reduce((a, l) => a + l.netWeightGold, 0);
  const today = todayInIndia();
  const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
  const pill = (l: (typeof loans)[number]): { label: string; variant: BadgeVariant } => {
    if (l.settlementStatus === 1) return { label: tLoan('settlement.closed'), variant: 'grey' };
    if (l.settlementStatus === 2) return { label: tLoan('settlement.renewed'), variant: 'grey' };
    if (l.atBank) return { label: tLoan('list.at_bank', { bank: l.atBank }), variant: 'blue' };
    const d = Math.round((Date.parse(today) - Date.parse(l.renewalDate)) / 86_400_000);
    if (d === 0) return { label: tLoan('list.due_today'), variant: 'amber' };
    if (d > 0) return { label: tLoan('list.days_overdue', { count: d }), variant: 'red' };
    return { label: tLoan('settlement.open'), variant: 'green' };
  };
  const docRow = (label: string, detail: string, ok: boolean, okLabel: string) => (
    <tr className="border-b border-line last:border-0">
      <td className="px-5 py-2.5 font-semibold">{label}</td>
      <td className="px-3 py-2.5 text-ink-2">{detail}</td>
      <td className="px-5 py-2.5">
        <Badge variant={ok ? 'green' : 'amber'}>{ok ? okLabel : t('profile.missing')}</Badge>
      </td>
    </tr>
  );

  return (
    <div>
      <PageHeader
        title={customer.name}
        subtitle={t('profile.since', { date: formatDateIN(customer.createdOn.slice(0, 10)), id: customer.customerId })}
        actions={
          <>
            <Link to={`/customers/${customer.id}/edit`} className="no-underline hover:no-underline">
              <Button variant="secondary">{t('profile.edit')}</Button>
            </Link>
            <Link to={`/loans/new?customerId=${customer.id}&reloan=1`} className="no-underline hover:no-underline">
              <Button variant="secondary">{t('common:actions.reloan')}</Button>
            </Link>
            <Link to={`/loans/new?customerId=${customer.id}`} className="no-underline hover:no-underline">
              <Button className="bg-gold text-navy hover:bg-[#d9a93c]">+ {t('common:actions.new_loan')}</Button>
            </Link>
          </>
        }
      />

      {customer.isBlacklisted && (
        <div className="mb-5 rounded-xl border border-[#F2C6BC] bg-[#FBE4DF] px-4 py-3">
          <Badge variant="danger">{t('fields.blacklisted')}</Badge>
          {customer.blacklistReason && <p className="mt-2 text-sm text-[#8F2D1F]">{customer.blacklistReason}</p>}
          {customer.blacklistedAt && (
            <p className="mt-1 text-xs text-[#8F2D1F]">
              {t('fields.blacklisted_at')}: {formatDateTimeIN(customer.blacklistedAt)}
            </p>
          )}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <div className="min-w-0 space-y-5">
          <Card className="p-0" data-testid="customer-loans">
            <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('profile.loans')}</h2>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                    <th className="px-5 py-2.5">{tLoan('columns.receipt')}</th>
                    <th className="px-3 py-2.5">{tLoan('list.col_date')}</th>
                    <th className="px-3 py-2.5 text-right">{t('profile.net_g')}</th>
                    <th className="px-3 py-2.5 text-right">{tLoan('list.col_loan')}</th>
                    <th className="px-5 py-2.5">{tLoan('columns.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {loans.map((l) => {
                    const p = pill(l);
                    return (
                      <tr key={l.id} className="border-b border-line last:border-0">
                        <td className="px-5 py-2.5 tabular-nums">
                          <Link to={`/loans/${l.id}`} className="font-semibold text-[#8A6100] underline">
                            {l.invoiceNo}
                          </Link>
                        </td>
                        <td className="px-3 py-2.5">{formatDateIN(l.loanDate)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{(l.netWeightGold || l.netWeightSilver).toFixed(3)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{inr(l.loanAmount)}</td>
                        <td className="px-5 py-2.5">
                          <Badge variant={p.variant}>{p.label}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                  {loansData && loans.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-5 py-6 text-center text-ink-2">
                        {t('profile.no_loans')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-0" data-testid="kyc-docs">
            <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('profile.kyc_documents')}</h2>
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                  <th className="px-5 py-2.5">{t('profile.document')}</th>
                  <th className="px-3 py-2.5">{t('profile.detail')}</th>
                  <th className="px-5 py-2.5">{tLoan('columns.status')}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-line">
                  <td className="px-5 py-2.5 font-semibold">{t('fields.aadhaar')}</td>
                  <td className="px-3 py-2.5 text-ink-2">
                    <AadhaarReveal customerId={customer.id} masked={customer.aadhaarMasked} />
                  </td>
                  <td className="px-5 py-2.5">
                    <Badge variant={customer.aadhaarMasked ? 'green' : 'amber'}>{customer.aadhaarMasked ? t('profile.verified') : t('profile.missing')}</Badge>
                  </td>
                </tr>
                {docRow(t('fields.pan'), customer.panNo ? `${customer.panNo.slice(0, 5)}••••${customer.panNo.slice(-1)}` : t('profile.not_given'), !!customer.panNo, t('profile.verified'))}
                {docRow(t('fields.photo'), customer.photoUrl ? t('profile.on_file') : t('profile.not_captured'), !!customer.photoUrl, t('profile.on_file'))}
                {customer.kycDocuments.map((d) => (
                  <tr key={d.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-2.5 font-semibold">{d.documentType}</td>
                    <td className="px-3 py-2.5">
                      <a href={d.fileUrl} target="_blank" rel="noreferrer" className="text-ink underline">
                        {d.fileName}
                      </a>
                    </td>
                    <td className="px-5 py-2.5">
                      <Badge variant="green">{t('profile.on_file')}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <div role="tablist" className="flex gap-2">
            {(['activity', 'statement'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={`min-h-9 rounded-full border px-4 text-sm font-bold ${tab === k ? 'border-navy bg-navy text-white' : 'border-line bg-white text-ink-2 hover:text-navy'}`}
              >
                {k === 'activity' ? t('activity.title') : t('statement.tab')}
              </button>
            ))}
          </div>
          {tab === 'activity' ? <CustomerActivityTimeline customerId={customer.id} /> : <CustomerStatement customerId={customer.id} />}
        </div>

        <div className="space-y-5">
          <Card data-testid="customer-contact">
            <div className="flex items-start justify-between gap-3">
              <h2 className="m-0 text-lg font-bold text-ink">{t('sections.contact')}</h2>
              {customer.photoUrl && <img src={customer.photoUrl} alt={customer.name} className="h-14 w-14 rounded-xl object-cover" />}
            </div>
            <dl className="mt-2 space-y-1.5 text-sm">
              <Row k={t('fields.mobile')} v={customer.mobileNo || '—'} />
              <Row k={t('fields.whatsapp')} v={customer.whatsappOptIn ? t('whatsapp.opted_in') : t('whatsapp.not_opted_in')} />
              <Row k={t('fields.father_husband')} v={customer.fatherHusbandName || '—'} />
              <Row k={t('sections.address')} v={[customer.address1, customer.address2, customer.city, customer.pinCode].filter(Boolean).join(', ')} />
              {customer.occupation && <Row k={t('fields.occupation')} v={customer.occupation} />}
              <Row k={t('sections.nominee')} v={customer.nomineeName ? `${customer.nomineeName}${customer.nomineeRelation ? ` (${customer.nomineeRelation})` : ''}` : '—'} />
              {customer.referenceName && <Row k={t('sections.reference')} v={`${customer.referenceName}${customer.referenceMobile ? ` · ${customer.referenceMobile}` : ''}`} />}
            </dl>
          </Card>
          <Card data-testid="customer-summary">
            <h2 className="m-0 mb-2 text-lg font-bold text-ink">{t('profile.summary')}</h2>
            <dl className="space-y-1.5 text-sm">
              <Row k={t('profile.open_loans')} v={`${open.length} · ${inr(openAmount)}`} />
              <Row k={t('profile.gold_pledged')} v={`${goldPledged.toFixed(3)} g`} />
              <Row k={t('profile.all_loans')} v={String(loansData?.pagination.total ?? loans.length)} />
              <Row k={t('profile.watch_list')} v={customer.isBlacklisted ? t('profile.yes') : t('profile.no')} />
            </dl>
          </Card>
        </div>
      </div>

      <Link to="/customers" className="mt-6 inline-block text-sm font-medium text-ink-2 no-underline hover:text-ink">
        ← {t('common:nav.customers')}
      </Link>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-ink-2">{k}</dt>
      <dd className="text-right font-semibold">{v}</dd>
    </div>
  );
}
