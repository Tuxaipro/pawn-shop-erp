import { addDays, todayInIndia } from '../../lib/todayIndia';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useModuleSettings } from '../../context/ModuleSettingsContext';
import { auctionsApi } from '../../api/modules';
import { useBranch } from '../../context/BranchContext';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { formatDateIN } from '../../lib/formatDate';
import { Field, Input, Select } from '../../components/ui/Input';

function formatMoney(value: number) {
  return `₹${value.toLocaleString('en-IN')}`;
}

export function AuctionsPage() {
  const { t } = useTranslation();
  const { branchId } = useBranch();
  const { hasFeature } = useModuleSettings();
  const gstOn = hasFeature('gst');
  const queryClient = useQueryClient();
  const today = todayInIndia();

  const [selectedLoan, setSelectedLoan] = useState('');
  const [auctionDate, setAuctionDate] = useState('');
  const [saleForms, setSaleForms] = useState<Record<number, { saleAmount: string; buyerName: string; charges: string }>>({});
  const [previewId, setPreviewId] = useState<number | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['auctions', branchId],
    queryFn: () => auctionsApi.list(branchId),
  });

  const { data: eligible } = useQuery({
    queryKey: ['auctions', 'eligible', branchId],
    queryFn: () => auctionsApi.eligibleLoans(branchId),
  });

  const { data: preview } = useQuery({
    queryKey: ['auctions', 'settlement', previewId, branchId],
    queryFn: () => auctionsApi.settlement(previewId!, branchId),
    enabled: previewId != null,
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['auctions'] });

  const createNotice = useMutation({
    mutationFn: () =>
      auctionsApi.create(branchId, {
        loanId: Number(selectedLoan),
        noticeDate: today,
        auctionDate: auctionDate || undefined,
      }),
    onSuccess: () => {
      invalidate();
      setSelectedLoan('');
      setAuctionDate('');
    },
  });

  const recordSale = useMutation({
    mutationFn: (id: number) => {
      const form = saleForms[id] ?? { saleAmount: '', buyerName: '', charges: '1000' };
      return auctionsApi.recordSale(id, branchId, {
        saleAmount: Number(form.saleAmount),
        buyerName: form.buyerName,
        auctionCharges: Number(form.charges || 1000),
      });
    },
    onSuccess: invalidate,
  });

  const complete = useMutation({
    mutationFn: (id: number) => auctionsApi.complete(id, branchId),
    onSuccess: invalidate,
  });

  const markRefund = useMutation({
    mutationFn: (id: number) => auctionsApi.markRefundPaid(id, branchId),
    onSuccess: invalidate,
  });

  const toggleFlag = useMutation({
    mutationFn: ({ id, field, value }: { id: number; field: 'legalNoticeSent' | 'advertisementSent'; value: boolean }) =>
      auctionsApi.update(id, branchId, { [field]: value }),
    onSuccess: invalidate,
  });

  const result = data as { items?: Array<Record<string, unknown>> };
  const items = result?.items ?? [];
  const eligibleLoans = (eligible as Array<Record<string, unknown>>) ?? [];
  const settlement = preview as Record<string, number> | undefined;

  const [openSale, setOpenSale] = useState<number | null>(null);
  const [showNotice, setShowNotice] = useState(false);
  const noticeAll = useMutation({
    mutationFn: async () => {
      const date = addDays(today, 14);
      for (const l of eligibleLoans) {
        await auctionsApi.create(branchId, { loanId: Number(l.loanId), noticeDate: today, auctionDate: date });
      }
    },
    onSuccess: invalidate,
  });

  const stage = (r: Record<string, unknown>) =>
    r.status === 'sold' || r.status === 'completed' ? 'sold' : r.advertisementSent ? 'advertised' : r.legalNoticeSent ? 'legal' : 'notice';
  const columns: { key: 'notice' | 'legal' | 'advertised' | 'sold'; items: Array<Record<string, unknown>> }[] = (['notice', 'legal', 'advertised', 'sold'] as const).map((k) => ({
    key: k,
    items: items.filter((r) => stage(r) === k && !(r.status === 'completed' && r.refundStatus !== 'pending')),
  }));
  const done = items.filter((r) => r.status === 'completed' && r.refundStatus !== 'pending');

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('nav.auctions')}
        subtitle={t('auc.subtitle')}
        actions={
          <>
            <Button type="button" variant="secondary" onClick={() => setShowNotice((v) => !v)}>
              {t('auc.one_notice')}
            </Button>
            {eligibleLoans.length > 0 && (
              <Button type="button" className="bg-gold text-navy hover:bg-[#d9a93c]" onClick={() => noticeAll.mutate()} disabled={noticeAll.isPending} data-testid="notice-all">
                {t('auc.notice_all', { count: eligibleLoans.length })}
              </Button>
            )}
          </>
        }
      />

      {showNotice && (
        <Card>
          <h2 className="m-0 text-lg font-bold text-ink">{t('auc.create_title')}</h2>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Field label={t('auc.eligible')}>
              <Select value={selectedLoan} onChange={(e) => setSelectedLoan(e.target.value)} className="min-w-72">
                <option value="">{t('auc.select_loan')}</option>
                {eligibleLoans.map((l) => (
                  <option key={String(l.loanId)} value={String(l.loanId)}>
                    {String(l.invoiceNo)} — {String(l.customerName)} ({formatMoney(Number(l.loanAmount))})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('auc.auction_date')}>
              <Input type="date" value={auctionDate} onChange={(e) => setAuctionDate(e.target.value)} />
            </Field>
            <Button type="button" onClick={() => createNotice.mutate()} disabled={!selectedLoan || createNotice.isPending}>
              {t('auc.issue')}
            </Button>
          </div>
        </Card>
      )}

      {isLoading ? (
        <p className="text-sm text-ink-2">{t('loading')}</p>
      ) : (
        <div className="grid items-start gap-3.5 sm:grid-cols-2 xl:grid-cols-4" data-testid="auction-board">
          {columns.map((col) => (
            <section key={col.key} className="flex min-w-0 flex-col gap-2.5 rounded-[14px] bg-row p-3" aria-label={t(`auc.col_${col.key}`)}>
              <h2 className="m-0 flex items-center justify-between text-[15px] font-bold text-ink">
                {t(`auc.col_${col.key}`)}
                <span className="rounded-full bg-white px-2 py-0.5 text-xs">{col.items.length}</span>
              </h2>
              {col.items.map((row) => {
                const id = Number(row.id);
                const form = saleForms[id] ?? { saleAmount: '', buyerName: '', charges: '1000' };
                return (
                  <article key={id} className="flex flex-col gap-1.5 rounded-xl border border-line bg-white p-3 text-[13px]">
                    <Link to={`/loans/${String(row.loanId)}`} className="text-sm font-bold text-ink no-underline hover:underline">
                      {String(row.invoiceNo)} · {String(row.customerName)}
                    </Link>
                    {row.loanAmount != null && <div className="text-ink-2">{formatMoney(Number(row.loanAmount))}</div>}
                    <div className="text-ink-2">
                      {col.key === 'sold'
                        ? t('auc.sold_line', { amount: row.saleAmount ? formatMoney(Number(row.saleAmount)) : '—' })
                        : t('auc.auction_on', { date: row.auctionDate ? formatDateIN(String(row.auctionDate)) : '—' })}
                    </div>
                    {col.key === 'sold' && row.surplusRefund ? <div className="font-semibold text-[#1E7A44]">{t('auc.surplus', { amount: formatMoney(Number(row.surplusRefund)) })}</div> : null}
                    {col.key === 'sold' && row.deficitAmount ? <div className="font-semibold text-[#A23B2A]">{t('auc.deficit', { amount: formatMoney(Number(row.deficitAmount)) })}</div> : null}
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {col.key === 'notice' && (
                        <button type="button" className={chip} onClick={() => toggleFlag.mutate({ id, field: 'legalNoticeSent', value: true })}>
                          {t('auc.mark_legal')}
                        </button>
                      )}
                      {(col.key === 'notice' || col.key === 'legal') && (
                        <button type="button" className={chip} onClick={() => toggleFlag.mutate({ id, field: 'advertisementSent', value: true })}>
                          {t('auc.mark_advertised')}
                        </button>
                      )}
                      {col.key !== 'sold' && (
                        <button type="button" className={chip} onClick={() => setOpenSale(openSale === id ? null : id)}>
                          {t('auc.record_sale')}
                        </button>
                      )}
                      <button type="button" className={chip} onClick={() => setPreviewId(id)}>
                        {t('auc.preview')}
                      </button>
                      {row.status === 'sold' && (
                        <button type="button" className={chipDark} onClick={() => complete.mutate(id)} disabled={complete.isPending}>
                          {t('auc.complete')}
                        </button>
                      )}
                      {row.refundStatus === 'pending' && (
                        <button type="button" className={chipDark} onClick={() => markRefund.mutate(id)} disabled={markRefund.isPending}>
                          {t('auc.refund_paid')}
                        </button>
                      )}
                      {gstOn && col.key === 'sold' && (
                        <Link to={`/gst?auction=${id}`} className={chip}>
                          {t('gst_invoice', { ns: 'gst', defaultValue: 'GST invoice' })}
                        </Link>
                      )}
                    </div>
                    {openSale === id && (
                      <div className="mt-2 grid gap-1.5">
                        <Input placeholder={t('auc.sale_amount')} type="number" value={form.saleAmount} onChange={(e) => setSaleForms((f) => ({ ...f, [id]: { ...form, saleAmount: e.target.value } }))} />
                        <Input placeholder={t('auc.buyer')} value={form.buyerName} onChange={(e) => setSaleForms((f) => ({ ...f, [id]: { ...form, buyerName: e.target.value } }))} />
                        <Input placeholder={t('auc.charges')} type="number" value={form.charges} onChange={(e) => setSaleForms((f) => ({ ...f, [id]: { ...form, charges: e.target.value } }))} />
                        <Button type="button" onClick={() => recordSale.mutate(id)} disabled={!form.saleAmount || !form.buyerName || recordSale.isPending}>
                          {t('auc.save_sale')}
                        </Button>
                        {recordSale.error && <p className="text-xs text-red-700">{(recordSale.error as Error).message}</p>}
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          ))}
        </div>
      )}
      <p className="text-xs text-ink-2">{t('auc.bank_note', { count: done.length })}</p>

      {settlement && previewId && (
        <Card className="max-w-lg">
          <h2 className="m-0 text-lg font-bold text-ink">{t('auc.settlement_title', { id: previewId })}</h2>
          <dl className="mt-3 grid gap-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-ink-2">{t('auc.s_sale')}</dt><dd>{formatMoney(settlement.saleAmount ?? 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-2">{t('auc.s_principal')}</dt><dd>{formatMoney(settlement.principalOutstanding ?? 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-2">{t('auc.s_interest')}</dt><dd>{formatMoney(settlement.interestOwed ?? 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-2">{t('auc.s_charges')}</dt><dd>{formatMoney((settlement.auctionCharges ?? 0) + (settlement.penaltyAmount ?? 0))}</dd></div>
            <div className="flex justify-between border-t border-line pt-1.5 font-semibold"><dt>{t('auc.s_surplus')}</dt><dd>{formatMoney(settlement.surplusRefund ?? 0)}</dd></div>
            {(settlement.deficitAmount ?? 0) > 0 && (
              <div className="flex justify-between text-[#A23B2A]"><dt>{t('auc.s_deficit')}</dt><dd>{formatMoney(settlement.deficitAmount ?? 0)}</dd></div>
            )}
          </dl>
        </Card>
      )}
    </div>
  );
}

const chip = 'inline-flex min-h-8 items-center rounded-lg border border-line-2 bg-white px-2.5 text-xs font-semibold text-ink no-underline hover:border-navy hover:no-underline';
const chipDark = 'inline-flex min-h-8 items-center rounded-lg bg-navy px-2.5 text-xs font-semibold text-white';
