import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { subscriptionApi } from '../../api/subscription';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input, Select } from '../../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { formatDateIN } from '../../lib/formatDate';

const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${n.toLocaleString('en-IN')}`);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="text-right font-medium text-zinc-950">{children}</dd>
    </div>
  );
}

/** Owner only: plan, AutoPay, payments and receipts (data from Cyberzio's billing). */
export function SubscriptionPage() {
  const { t } = useTranslation('subscription');
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['subscription'], queryFn: subscriptionApi.get, retry: false });
  const [branches, setBranches] = useState<string>('');
  const [planCode, setPlanCode] = useState('');

  const go = (url: string) => window.open(url, '_blank', 'noopener');
  const payNow = useMutation({ mutationFn: subscriptionApi.payNow, onSuccess: (r) => go(r.url), onError: (e: Error) => toast(e.message, 'error') });
  const mandate = useMutation({ mutationFn: subscriptionApi.mandate, onSuccess: (r) => go(r.url), onError: (e: Error) => toast(e.message, 'error') });
  const change = useMutation({
    mutationFn: subscriptionApi.change,
    onSuccess: (r) => {
      toast(r.adjustment ? t('changed_adjust', { amount: inr(Math.abs(r.adjustment)), sign: r.adjustment > 0 ? '+' : '−' }) : t('changed'), 'success');
      if (r.mandateUrl) go(r.mandateUrl);
      queryClient.invalidateQueries({ queryKey: ['subscription'] });
      queryClient.invalidateQueries({ queryKey: ['entitlements'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const pdf = useMutation({ mutationFn: subscriptionApi.receiptLink, onSuccess: (r) => go(r.url), onError: (e: Error) => toast(e.message, 'error') });

  if (isLoading) return <p className="text-sm text-zinc-500">…</p>;
  if (error) {
    // A shop without a Cyberzio subscription record (on-premise, or a local test shop).
    const notLinked = (error as { status?: number }).status === 404 || /not found in billing/i.test((error as Error).message);
    return <Alert>{notLinked ? t('not_linked') : (error as Error).message}</Alert>;
  }
  if (!data) return null;
  if (data.mode === 'licence') {
    const l = data.licence;
    return (
      <Card className="max-w-xl p-4">
        <CardTitle>{t('licence_title')}</CardTitle>
        <dl className="mt-3 divide-y divide-zinc-100">
          <Row label={t('licence_state')}>{l?.state}</Row>
          {l?.customerName && <Row label={t('licensed_to')}>{l.customerName}</Row>}
          {l?.expiresOn && <Row label={t('valid_till')}>{formatDateIN(l.expiresOn)}</Row>}
          {l?.maxBranches != null && <Row label={t('branches')}>{l.maxBranches}</Row>}
        </dl>
      </Card>
    );
  }
  if (data.mode === 'not_connected') return <Alert variant="info">{t('not_connected')}</Alert>;

  const open = data.openReceipt;
  const maxBranches = data.plan?.maxBranches ?? 50;
  return (
    <div className="space-y-6">
      {open?.status === 'failed' && (
        <Alert>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {t('failed', { amount: inr(open.amount), reason: open.reason ?? '' })}{' '}
              {open.nextRetryOn ? t('retry_on', { date: formatDateIN(open.nextRetryOn) }) : ''}
            </span>
            <Button onClick={() => payNow.mutate()} disabled={payNow.isPending}>
              {t('pay_now', { amount: inr(open.amount) })}
            </Button>
          </div>
        </Alert>
      )}
      {data.status === 'read_only' && <Alert>{t('read_only')}</Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-4">
          <CardTitle>{t('your_plan')}</CardTitle>
          <dl className="mt-3 divide-y divide-zinc-100">
            <Row label={t('plan')}>
              {data.plan?.name} · {t(`cycle.${data.cycle}`)}
            </Row>
            <Row label={t('branches')}>
              {data.branches}
              {data.plan && data.branches! > data.plan.includedBranches
                ? ` (${data.plan.includedBranches} ${t('included')} + ${data.branches! - data.plan.includedBranches} × ${inr(data.plan.extraBranchPrice)})`
                : ''}
            </Row>
            <Row label={data.cycle === 'yearly' ? t('yearly_charge') : t('monthly_charge')}>{inr(data.charge?.amount)}</Row>
            <Row label={t('next_charge')}>
              {inr(data.nextCharge)} · {formatDateIN(data.nextChargeOn ?? null)}
            </Row>
          </dl>
          <p className="mt-2 text-xs text-zinc-500">{t('notice_hint')}</p>
          {data.yearly && data.yearly.saving > 0 && (
            <div className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
              {t('switch_yearly', { yearly: inr(data.yearly.yearly), monthly: inr(data.yearly.monthlyYear), saving: inr(data.yearly.saving) })}
              <div className="mt-2">
                <Button variant="secondary" onClick={() => change.mutate({ cycle: 'yearly' })} disabled={change.isPending}>
                  {t('switch_yearly_btn')}
                </Button>
              </div>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-zinc-100 pt-4">
            <Field label={t('change_branches')} className="w-36">
              <Input type="number" min={1} max={maxBranches} value={branches} placeholder={String(data.branches)} onChange={(e) => setBranches(e.target.value)} />
            </Field>
            <Field label={t('change_plan')} className="w-44">
              <Select value={planCode} onChange={(e) => setPlanCode(e.target.value)}>
                <option value="">{data.plan?.name}</option>
                {data.plans
                  ?.filter((p) => p.code !== data.plan?.code)
                  .map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name} · {inr(p.monthly)}
                    </option>
                  ))}
              </Select>
            </Field>
            <Button
              variant="secondary"
              disabled={change.isPending || (!branches && !planCode)}
              onClick={() =>
                window.confirm(t('change_confirm')) &&
                change.mutate({ ...(branches ? { branches: Number(branches) } : {}), ...(planCode ? { planCode } : {}) })
              }
            >
              {t('apply_change')}
            </Button>
          </div>
          <p className="mt-2 text-xs text-zinc-500">{t('prorate_hint')}</p>
        </Card>

        <Card className="p-4">
          <CardTitle>{t('autopay')}</CardTitle>
          <dl className="mt-3 divide-y divide-zinc-100">
            <Row label={t('status')}>
              <Badge variant={data.autopay?.status === 'active' ? 'open' : data.autopay?.status === 'revoked' ? 'danger' : 'soon'}>
                {t(`mandate.${data.autopay?.status ?? 'none'}`)}
              </Badge>
            </Row>
            {data.autopay?.gateway && <Row label={t('through')}>{data.autopay.gateway}</Row>}
            <Row label={t('max_debit')}>{inr(data.autopay?.max)}</Row>
            {data.autopay?.expiry && <Row label={t('valid_till')}>{formatDateIN(data.autopay.expiry)}</Row>}
          </dl>
          <p className="mt-3 text-xs text-zinc-500">{t('autopay_hint')}</p>
          {data.autopay?.status !== 'active' && (data.charge?.amount ?? 0) <= 15000 && (
            <Button className="mt-3" onClick={() => mandate.mutate()} disabled={mandate.isPending}>
              {t('setup_autopay')}
            </Button>
          )}
          {data.usage && (
            <div className="mt-6 border-t border-zinc-100 pt-4">
              <CardTitle>{t('usage')}</CardTitle>
              <dl className="mt-2 divide-y divide-zinc-100">
                <Row label={t('branches')}>
                  {data.usage.branches} / {data.branches}
                </Row>
                <Row label={t('staff')}>
                  {data.usage.staff}
                  {data.plan?.maxStaff ? ` / ${data.plan.maxStaff}` : ''}
                </Row>
                <Row label={t('whatsapp_month')}>{data.usage.whatsapp}</Row>
              </dl>
            </div>
          )}
        </Card>
      </div>

      <TableCard>
        <DataTable>
          <THead>
            <tr>
              <TH>{t('cols.date')}</TH>
              <TH>{t('cols.description')}</TH>
              <TH>{t('cols.amount')}</TH>
              <TH>{t('cols.status')}</TH>
              <TH> </TH>
            </tr>
          </THead>
          <TBody>
            {data.receipts?.map((r) => (
              <tr key={r.id}>
                <TD>{formatDateIN(r.date)}</TD>
                <TD>
                  <div>{r.description}</div>
                  <div className="text-xs text-zinc-500">{r.number}</div>
                </TD>
                <TD className="tabular-nums">{inr(r.amount)}</TD>
                <TD>
                  <Badge variant={r.status === 'paid' ? 'open' : r.status === 'failed' ? 'danger' : 'soon'}>{t(`receipt_status.${r.status}`, r.status)}</Badge>
                </TD>
                <TD>
                  {r.status === 'paid' && (
                    <Button variant="plain" onClick={() => pdf.mutate(r.id)}>
                      {t('download_pdf')}
                    </Button>
                  )}
                </TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
      {data.support && (data.support.phone || data.support.email) && !data.support.phone.startsWith('[') && (
        <p className="text-xs text-zinc-500">
          {t('help', { phone: data.support.phone, email: data.support.email })}
        </p>
      )}
    </div>
  );
}
