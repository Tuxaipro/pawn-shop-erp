import { todayInIndia } from '../../lib/todayIndia';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { investmentsApi } from '../../api/modules';
import { useBranch } from '../../context/BranchContext';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { formatDateIN } from '../../lib/formatDate';
import { Field, Input, Select } from '../../components/ui/Input';

function formatMoney(value: number) {
  return `${value < 0 ? '-' : ''}₹${Math.abs(value).toLocaleString('en-IN')}`;
}

export function InvestmentsPage() {
  const { t } = useTranslation();
  const { branchId } = useBranch();
  const queryClient = useQueryClient();
  const today = todayInIndia();

  const [showForm, setShowForm] = useState(false);
  const [ledgerId, setLedgerId] = useState<number | null>(null);
  const [form, setForm] = useState({
    investorType: 'owner',
    investorName: '',
    amount: '',
    investmentDate: today,
    profitSharePct: '',
    purpose: '',
  });
  const [profitForm, setProfitForm] = useState({ amount: '', txnDate: today, notes: '' });

  const { data: summary } = useQuery({
    queryKey: ['investments', 'summary', branchId],
    queryFn: () => investmentsApi.summary(branchId),
  });

  const { data: list, isLoading } = useQuery({
    queryKey: ['investments', branchId],
    queryFn: () => investmentsApi.list(branchId),
  });

  const { data: ledger } = useQuery({
    queryKey: ['investments', 'ledger', ledgerId],
    queryFn: () => investmentsApi.ledger(ledgerId!),
    enabled: ledgerId != null,
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['investments'] });

  const create = useMutation({
    mutationFn: () =>
      investmentsApi.create(branchId, {
        investorType: form.investorType,
        investorName: form.investorName,
        amount: Number(form.amount),
        investmentDate: form.investmentDate,
        profitSharePct: form.profitSharePct ? Number(form.profitSharePct) : 0,
        purpose: form.purpose,
      }),
    onSuccess: () => {
      invalidate();
      setShowForm(false);
      setForm((f) => ({ ...f, investorName: '', amount: '', purpose: '' }));
    },
  });

  const withdraw = useMutation({
    mutationFn: (id: number) => investmentsApi.withdraw(id),
    onSuccess: invalidate,
  });

  const profitShare = useMutation({
    mutationFn: () =>
      investmentsApi.profitShare(ledgerId!, {
        amount: Number(profitForm.amount),
        txnDate: profitForm.txnDate,
        notes: profitForm.notes,
      }),
    onSuccess: () => {
      invalidate();
      setProfitForm((f) => ({ ...f, amount: '', notes: '' }));
    },
  });

  const items = (list as Array<Record<string, unknown>>) ?? [];
  const ledgerData = ledger as { investorName?: string; transactions?: Array<Record<string, unknown>> } | undefined;

  const active = items.filter((r) => r.status === 'active');
  const withdrawn = items.filter((r) => r.status !== 'active');
  const th = 'px-3 py-2.5';
  const kpi = (label: string, value: string, sub?: string) => (
    <Card className="px-[18px] py-4">
      <p className="text-[13px] font-semibold text-ink-2">{label}</p>
      <p className="mt-1.5 font-display text-[26px] font-bold leading-none tabular-nums text-ink">{value}</p>
      {sub && <p className="mt-2 text-xs text-ink-2">{sub}</p>}
    </Card>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('nav.investments')}
        subtitle={t('inv.subtitle')}
        actions={
          <Button type="button" className="bg-gold text-navy hover:bg-[#d9a93c]" onClick={() => setShowForm((v) => !v)} data-testid="new-investment">
            {showForm ? t('actions.cancel') : `+ ${t('inv.record')}`}
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3" data-testid="inv-kpis">
        {kpi(t('inv.total'), formatMoney((summary as { totalCapital?: number })?.totalCapital ?? 0), t('inv.investors_n', { count: active.length }))}
        {kpi(t('inv.partners'), String(active.filter((r) => r.investorType !== 'owner').length), t('inv.partners_sub'))}
        {kpi(t('inv.withdrawn'), formatMoney(withdrawn.reduce((a, r) => a + Number(r.amount ?? 0), 0)), t('inv.withdrawn_sub', { count: withdrawn.length }))}
      </div>

      {showForm && (
        <Card className="max-w-3xl">
          <h2 className="m-0 text-lg font-bold text-ink">{t('inv.record')}</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Field label={t('inv.type')}>
              <Select value={form.investorType} onChange={(e) => setForm((f) => ({ ...f, investorType: e.target.value }))}>
                <option value="owner">{t('inv.type_owner')}</option>
                <option value="partner">{t('inv.type_partner')}</option>
                <option value="other">{t('inv.type_other')}</option>
              </Select>
            </Field>
            <Field label={t('inv.investor')}>
              <Input value={form.investorName} onChange={(e) => setForm((f) => ({ ...f, investorName: e.target.value }))} />
            </Field>
            <Field label={t('inv.amount')}>
              <Input type="number" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} />
            </Field>
            <Field label={t('inv.date')}>
              <Input type="date" value={form.investmentDate} onChange={(e) => setForm((f) => ({ ...f, investmentDate: e.target.value }))} />
            </Field>
            <Field label={t('inv.share')}>
              <Input type="number" value={form.profitSharePct} onChange={(e) => setForm((f) => ({ ...f, profitSharePct: e.target.value }))} />
            </Field>
            <Field label={t('inv.purpose')}>
              <Input value={form.purpose} onChange={(e) => setForm((f) => ({ ...f, purpose: e.target.value }))} />
            </Field>
          </div>
          <Button type="button" className="mt-4" onClick={() => create.mutate()} disabled={create.isPending || !form.investorName || !form.amount}>
            {t('actions.save')}
          </Button>
        </Card>
      )}

      <Card className="p-0" data-testid="investors">
        <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('inv.investors')}</h2>
        {isLoading ? (
          <p className="px-5 py-4 text-sm text-ink-2">{t('loading')}</p>
        ) : (
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                <th className="px-5 py-2.5">{t('inv.investor')}</th>
                <th className={`${th} text-right`}>{t('inv.invested')}</th>
                <th className={`${th} text-right`}>{t('inv.share')}</th>
                <th className={th}>{t('inv.since')}</th>
                <th className={th}>{t('inv.status')}</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={String(row.id)} className="border-b border-line last:border-0">
                  <td className="px-5 py-2.5 font-semibold">
                    {String(row.investorName)} <span className="font-normal text-ink-2">({t(`inv.type_${String(row.investorType)}`, { defaultValue: String(row.investorType) })})</span>
                  </td>
                  <td className={`${th} text-right tabular-nums`}>{formatMoney(Number(row.amount))}</td>
                  <td className={`${th} text-right tabular-nums`}>{Number(row.profitSharePct) ? `${Number(row.profitSharePct)}%` : '—'}</td>
                  <td className={th}>{row.investmentDate ? formatDateIN(String(row.investmentDate)) : '—'}</td>
                  <td className={th}>
                    <Badge variant={row.status === 'active' ? 'green' : 'grey'}>{t(`inv.status_${String(row.status)}`, { defaultValue: String(row.status) })}</Badge>
                  </td>
                  <td className="px-5 py-2.5 text-right">
                    <button type="button" className="px-2 text-sm font-semibold text-[#8A6100] hover:underline" onClick={() => setLedgerId(Number(row.id))}>
                      {t('inv.ledger')}
                    </button>
                    {row.status === 'active' && (
                      <button type="button" className="px-2 text-sm font-semibold text-ink-2 hover:underline" onClick={() => withdraw.mutate(Number(row.id))} disabled={withdraw.isPending}>
                        {t('inv.withdraw')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-6 text-center text-ink-2">{t('inv.none')}</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>

      {ledgerId && ledgerData && (
        <Card className="p-0" data-testid="inv-ledger">
          <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-[18px]">
            <h2 className="m-0 text-lg font-bold text-ink">{t('inv.ledger_title', { name: ledgerData.investorName })}</h2>
            <div className="flex items-end gap-2">
              <Field label={t('inv.profit_amount')}>
                <Input type="number" value={profitForm.amount} onChange={(e) => setProfitForm((f) => ({ ...f, amount: e.target.value }))} />
              </Field>
              <Button type="button" onClick={() => profitShare.mutate()} disabled={profitShare.isPending || !profitForm.amount}>
                {t('inv.record_profit')}
              </Button>
            </div>
          </div>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                <th className="px-5 py-2.5">{t('inv.date')}</th>
                <th className={th}>{t('inv.type')}</th>
                <th className={`${th} text-right`}>{t('inv.amount')}</th>
                <th className="px-5 py-2.5">{t('inv.notes')}</th>
              </tr>
            </thead>
            <tbody>
              {(ledgerData.transactions ?? []).map((tx) => (
                <tr key={String(tx.id)} className="border-b border-line last:border-0">
                  <td className="px-5 py-2.5">{formatDateIN(String(tx.txnDate))}</td>
                  <td className={th}>{String(tx.txnType)}</td>
                  <td className={`${th} text-right tabular-nums`}>{formatMoney(Number(tx.amount))}</td>
                  <td className="px-5 py-2.5">{String(tx.notes || '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
