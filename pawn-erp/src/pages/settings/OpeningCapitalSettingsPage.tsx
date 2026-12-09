import { type FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { openingEquityApi, type OpeningEquityRow } from '../../api/settings';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Input';
import { formatDateIN } from '../../lib/formatDate';
import { formatMoneyIN } from '../../lib/formatNumber';

type Form = { asOfDate: string; openingCapital: string; retainedEarnings: string; notes: string };

const toForm = (r: OpeningEquityRow): Form => ({
  asOfDate: r.asOfDate ?? '',
  openingCapital: r.asOfDate ? String(r.openingCapital) : '',
  retainedEarnings: r.asOfDate ? String(r.retainedEarnings) : '',
  notes: r.notes,
});

/** One branch's opening capital and earlier years' profit. */
function BranchCard({ row, canEdit }: { row: OpeningEquityRow; canEdit: boolean }) {
  const { t } = useTranslation('settings');
  const toast = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(() => toForm(row));
  const [error, setError] = useState('');

  useEffect(() => setForm(toForm(row)), [row]);

  const save = useMutation({
    mutationFn: () =>
      openingEquityApi.save(row.branchId, {
        asOfDate: form.asOfDate,
        openingCapital: Number(form.openingCapital) || 0,
        retainedEarnings: Number(form.retainedEarnings) || 0,
        notes: form.notes.trim(),
      }),
    onSuccess: () => {
      toast(t('opening_capital.saved'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['settings', 'opening-equity'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.asOfDate) {
      setError(t('opening_capital.date_required'));
      return;
    }
    save.mutate();
  };

  return (
    <Card className="p-4">
      <CardTitle>
        {row.branchName} <span className="text-sm font-normal text-ink-2">({row.branchCode})</span>
      </CardTitle>
      <p className="mt-1 text-sm text-ink-2">
        {row.asOfDate
          ? t('opening_capital.current', {
              date: formatDateIN(row.asOfDate),
              capital: formatMoneyIN(row.openingCapital),
              retained: formatMoneyIN(row.retainedEarnings),
            })
          : t('opening_capital.not_set')}
      </p>
      <form onSubmit={onSubmit} className="mt-4 grid gap-3 sm:grid-cols-3">
        <Field label={t('opening_capital.as_of')} required>
          <Input
            type="date"
            value={form.asOfDate}
            disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f, asOfDate: e.target.value }))}
          />
        </Field>
        <Field label={t('opening_capital.capital')}>
          <Input
            type="number"
            step="0.01"
            value={form.openingCapital}
            disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f, openingCapital: e.target.value }))}
          />
        </Field>
        <Field label={t('opening_capital.retained')}>
          <Input
            type="number"
            step="0.01"
            value={form.retainedEarnings}
            disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f, retainedEarnings: e.target.value }))}
          />
        </Field>
        <Field label={t('opening_capital.notes')} className="sm:col-span-3">
          <Input
            maxLength={500}
            value={form.notes}
            disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
          />
        </Field>
        {error && (
          <div className="sm:col-span-3">
            <Alert>{error}</Alert>
          </div>
        )}
        {canEdit && (
          <div className="sm:col-span-3">
            <Button type="submit" disabled={save.isPending}>
              {t('opening_capital.save')}
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

/**
 * Opening capital and profit of earlier years, per branch, as on a date. The balance sheet
 * adds them so both sides can match.
 */
export function OpeningCapitalSettingsPage() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const canEdit = user?.role === 'SUPER_ADMIN';
  const { data, error } = useQuery({ queryKey: ['settings', 'opening-equity'], queryFn: openingEquityApi.list });

  return (
    <div className="max-w-3xl space-y-4">
      <Card className="p-4">
        <CardTitle>{t('opening_capital.title')}</CardTitle>
        <p className="mt-1 text-sm text-ink-2">{t('opening_capital.help')}</p>
        <ul className="mt-2 list-disc pl-5 text-sm text-ink-2">
          <li>{t('opening_capital.help_date')}</li>
          <li>{t('opening_capital.help_capital')}</li>
          <li>{t('opening_capital.help_retained')}</li>
        </ul>
      </Card>
      {error && <Alert>{(error as Error).message}</Alert>}
      {!data ? (
        <p className="text-sm text-zinc-500">…</p>
      ) : (
        data.map((row) => <BranchCard key={row.branchId} row={row} canEdit={canEdit} />)
      )}
    </div>
  );
}
