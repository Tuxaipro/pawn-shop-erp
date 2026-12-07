import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { settingsApi, type LtvTier } from '../../api/settings';
import { useToast } from '../../context/ToastContext';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Input';

/** LTV limits by loan size, the "no rate, no loan" rule and the at-risk threshold. */
export function LendingSettingsPage() {
  const { t } = useTranslation('settings');
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['settings', 'lending'], queryFn: settingsApi.getLending });
  const [tiers, setTiers] = useState<LtvTier[]>([]);
  const [block, setBlock] = useState(true);
  const [atRisk, setAtRisk] = useState('90');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!data) return;
    setTiers(data.ltvTiers);
    setBlock(data.blockLoansWithoutRate);
    setAtRisk(String(data.atRiskLtvPercent));
  }, [data]);

  const save = useMutation({
    mutationFn: () =>
      settingsApi.updateLending({
        ltvTiers: tiers.map((tier, i) => ({ upTo: i === tiers.length - 1 ? null : tier.upTo, percent: tier.percent })),
        blockLoansWithoutRate: block,
        atRiskLtvPercent: Number(atRisk),
      }),
    onSuccess: () => {
      toast(t('lending.saved'), 'success');
      queryClient.invalidateQueries({ queryKey: ['settings', 'lending'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const setTier = (i: number, patch: Partial<LtvTier>) =>
    setTiers((list) => list.map((tier, idx) => (idx === i ? { ...tier, ...patch } : tier)));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const limits = tiers.slice(0, -1).map((x) => x.upTo ?? 0);
    if (limits.some((v, i) => !(v > 0) || (i > 0 && v <= limits[i - 1]))) {
      setError(t('lending.tiers_order'));
      return;
    }
    save.mutate();
  };

  if (!data) return <p className="text-sm text-zinc-500">…</p>;

  return (
    <form onSubmit={onSubmit} className="max-w-2xl space-y-6">
      <Card className="p-4">
        <CardTitle>{t('lending.ltv_title')}</CardTitle>
        <p className="mt-1 text-sm text-zinc-600">{t('lending.ltv_help')}</p>
        <div className="mt-4 space-y-3">
          {tiers.map((tier, i) => {
            const last = i === tiers.length - 1;
            return (
              <div key={i} className="flex flex-wrap items-end gap-3">
                <Field label={last ? t('lending.above_rest') : t('lending.up_to')} className="w-48">
                  {last ? (
                    <Input value={t('lending.no_limit')} readOnly className="bg-zinc-50" />
                  ) : (
                    <Input
                      type="number"
                      min={1}
                      value={tier.upTo ?? ''}
                      onChange={(e) => setTier(i, { upTo: Number(e.target.value) })}
                    />
                  )}
                </Field>
                <Field label={t('lending.percent')} className="w-32">
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    step="0.5"
                    value={tier.percent}
                    onChange={(e) => setTier(i, { percent: Number(e.target.value) })}
                  />
                </Field>
                {!last && tiers.length > 1 && (
                  <Button type="button" variant="danger" onClick={() => setTiers((l) => l.filter((_, idx) => idx !== i))}>
                    {t('lending.remove_tier')}
                  </Button>
                )}
              </div>
            );
          })}
          <Button
            type="button"
            variant="secondary"
            onClick={() => setTiers((l) => [...l.slice(0, -1), { upTo: (l.at(-2)?.upTo ?? 0) + 100000, percent: l.at(-1)?.percent ?? 75 }, l[l.length - 1]])}
          >
            + {t('lending.add_tier')}
          </Button>
        </div>
      </Card>

      <Card className="p-4">
        <CardTitle>{t('lending.rules_title')}</CardTitle>
        <label className="mt-3 flex items-start gap-2 text-sm text-zinc-700">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={block} onChange={(e) => setBlock(e.target.checked)} />
          <span>
            {t('lending.block_without_rate')}
            <span className="block text-xs text-zinc-500">{t('lending.block_without_rate_hint')}</span>
          </span>
        </label>
        <Field label={t('lending.at_risk')} className="mt-4 w-48">
          <Input type="number" min={1} max={200} value={atRisk} onChange={(e) => setAtRisk(e.target.value)} />
        </Field>
        <p className="mt-1 text-xs text-zinc-500">{t('lending.at_risk_hint')}</p>
      </Card>

      {error && <Alert>{error}</Alert>}
      <Button type="submit" disabled={save.isPending}>
        {t('lending.save')}
      </Button>
    </form>
  );
}
