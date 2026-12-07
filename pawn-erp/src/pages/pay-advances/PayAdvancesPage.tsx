import { todayInIndia } from '../../lib/todayIndia';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { payAdvancesApi } from '../../api/modules';
import { useBranch } from '../../context/BranchContext';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { formatDateIN } from '../../lib/formatDate';
import { Field, Input, Select } from '../../components/ui/Input';

function formatMoney(value: number) {
  return `₹${value.toLocaleString('en-IN')}`;
}

export function PayAdvancesPage() {
  const { t } = useTranslation();
  const { branchId } = useBranch();
  const queryClient = useQueryClient();
  const today = todayInIndia();

  const [showForm, setShowForm] = useState(false);
  const [recoverId, setRecoverId] = useState<number | null>(null);
  const [recoverAmount, setRecoverAmount] = useState('');
  const [form, setForm] = useState({
    advanceType: 'employee',
    partyName: '',
    amount: '',
    advanceDate: today,
    dueDate: '',
    purpose: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['pay-advances', branchId],
    queryFn: () => payAdvancesApi.list(branchId),
  });

  const { data: recoveries } = useQuery({
    queryKey: ['pay-advances', 'recoveries', recoverId],
    queryFn: () => payAdvancesApi.recoveries(recoverId!),
    enabled: recoverId != null,
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['pay-advances'] });

  const create = useMutation({
    mutationFn: () =>
      payAdvancesApi.create(branchId, {
        advanceType: form.advanceType,
        partyName: form.partyName,
        amount: Number(form.amount),
        advanceDate: form.advanceDate,
        dueDate: form.dueDate || undefined,
        purpose: form.purpose,
      }),
    onSuccess: () => {
      invalidate();
      setShowForm(false);
      setForm((f) => ({ ...f, partyName: '', amount: '', purpose: '' }));
    },
  });

  const settle = useMutation({
    mutationFn: () => payAdvancesApi.settle(recoverId!, Number(recoverAmount)),
    onSuccess: () => {
      invalidate();
      setRecoverAmount('');
    },
  });

  const result = data as { items?: Array<Record<string, unknown>>; totalPending?: number };
  const items = result?.items ?? [];
  const recoveryItems = (recoveries as Array<Record<string, unknown>>) ?? [];

  const open = items.filter((r) => r.status === 'pending');
  const closed = items.filter((r) => r.status !== 'pending');
  const th = 'px-3 py-2.5';
  const thead = 'border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2';

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('nav.pay_advances')}
        subtitle={t('pa.subtitle', { amount: formatMoney(result?.totalPending ?? 0) })}
        actions={
          <Button type="button" className="bg-gold text-navy hover:bg-[#d9a93c]" onClick={() => setShowForm((v) => !v)} data-testid="new-advance">
            {showForm ? t('actions.cancel') : `+ ${t('pa.new')}`}
          </Button>
        }
      />

      {showForm && (
        <Card className="max-w-3xl">
          <h2 className="m-0 text-lg font-bold text-ink">{t('pa.issue')}</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Field label={t('pa.type')}>
              <Select value={form.advanceType} onChange={(e) => setForm((f) => ({ ...f, advanceType: e.target.value }))}>
                <option value="employee">{t('pa.type_employee')}</option>
                <option value="vendor">{t('pa.type_vendor')}</option>
                <option value="customer">{t('pa.type_customer')}</option>
              </Select>
            </Field>
            <Field label={t('pa.party')}>
              <Input value={form.partyName} onChange={(e) => setForm((f) => ({ ...f, partyName: e.target.value }))} />
            </Field>
            <Field label={t('pa.amount')}>
              <Input type="number" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} />
            </Field>
            <Field label={t('pa.given')}>
              <Input type="date" value={form.advanceDate} onChange={(e) => setForm((f) => ({ ...f, advanceDate: e.target.value }))} />
            </Field>
            <Field label={t('pa.due')}>
              <Input type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
            </Field>
            <Field label={t('pa.purpose')}>
              <Input value={form.purpose} onChange={(e) => setForm((f) => ({ ...f, purpose: e.target.value }))} />
            </Field>
          </div>
          <Button type="button" className="mt-4" onClick={() => create.mutate()} disabled={create.isPending || !form.partyName || !form.amount}>
            {t('actions.save')}
          </Button>
          {create.error && <p className="mt-2 text-sm text-red-700">{(create.error as Error).message}</p>}
        </Card>
      )}

      <Card className="p-0" data-testid="open-advances">
        <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('pa.open_title')}</h2>
        {isLoading ? (
          <p className="px-5 py-4 text-sm text-ink-2">{t('loading')}</p>
        ) : (
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className={thead}>
                <th className="px-5 py-2.5">{t('pa.party')}</th>
                <th className={th}>{t('pa.given')}</th>
                <th className={`${th} text-right`}>{t('pa.amount')}</th>
                <th className={`${th} text-right`}>{t('pa.recovered')}</th>
                <th className={`${th} text-right`}>{t('pa.balance')}</th>
                <th className={th}>{t('pa.due')}</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {open.map((row) => (
                <tr key={String(row.id)} className="border-b border-line last:border-0">
                  <td className="px-5 py-2.5 font-semibold">
                    {String(row.partyName)} <span className="font-normal text-ink-2">({t(`pa.type_${String(row.advanceType)}`, { defaultValue: String(row.advanceType) })})</span>
                  </td>
                  <td className={th}>{row.advanceDate ? formatDateIN(String(row.advanceDate)) : '—'}</td>
                  <td className={`${th} text-right tabular-nums`}>{formatMoney(Number(row.amount ?? 0))}</td>
                  <td className={`${th} text-right tabular-nums`}>{formatMoney(Number(row.amount ?? 0) - Number(row.balance ?? 0))}</td>
                  <td className={`${th} text-right font-semibold tabular-nums`}>{formatMoney(Number(row.balance))}</td>
                  <td className={th}>
                    {row.dueDate ? formatDateIN(String(row.dueDate)) : '—'}
                    {Number(row.daysOverdue) > 0 && <Badge variant="red" className="ml-2">{t('pa.days_overdue', { count: Number(row.daysOverdue) })}</Badge>}
                  </td>
                  <td className="px-5 py-2.5 text-right">
                    <Button type="button" variant="secondary" onClick={() => setRecoverId(Number(row.id))}>
                      {t('pa.recover')}
                    </Button>
                  </td>
                </tr>
              ))}
              {open.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-center text-ink-2">{t('pa.none_open')}</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>

      {recoverId && (
        <Card className="p-0" data-testid="recoveries">
          <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-[18px]">
            <h2 className="m-0 text-lg font-bold text-ink">
              {t('pa.recoveries_title', { name: String(items.find((r) => Number(r.id) === recoverId)?.partyName ?? '') })}
            </h2>
            <div className="flex items-end gap-2">
              <Field label={t('pa.amount')}>
                <Input type="number" value={recoverAmount} onChange={(e) => setRecoverAmount(e.target.value)} />
              </Field>
              <Button type="button" onClick={() => settle.mutate()} disabled={settle.isPending || !recoverAmount}>
                {t('pa.record_recovery')}
              </Button>
            </div>
          </div>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className={thead}>
                <th className="px-5 py-2.5">{t('pa.date')}</th>
                <th className={`${th} text-right`}>{t('pa.amount')}</th>
                <th className="px-5 py-2.5">{t('pa.notes')}</th>
              </tr>
            </thead>
            <tbody>
              {recoveryItems.map((r) => (
                <tr key={String(r.id)} className="border-b border-line last:border-0">
                  <td className="px-5 py-2.5">{formatDateIN(String(r.recoveryDate))}</td>
                  <td className={`${th} text-right tabular-nums`}>{formatMoney(Number(r.amount))}</td>
                  <td className="px-5 py-2.5">{String(r.notes || '—')}</td>
                </tr>
              ))}
              {recoveryItems.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-5 py-5 text-center text-ink-2">{t('pa.no_recoveries')}</td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      )}

      {closed.length > 0 && (
        <Card className="p-0">
          <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('pa.settled_title')}</h2>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {closed.map((row) => (
                <tr key={String(row.id)} className="border-b border-line last:border-0">
                  <td className="px-5 py-2.5">{String(row.partyName)}</td>
                  <td className={`${th} text-right tabular-nums`}>{formatMoney(Number(row.amount ?? 0))}</td>
                  <td className="px-5 py-2.5"><Badge variant="green">{t('pa.settled')}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
