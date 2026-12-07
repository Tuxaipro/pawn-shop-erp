import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { settingsApi } from '../../api/settings';
import { useToast } from '../../context/ToastContext';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { notificationsApi } from '../../api/notifications';
import { customersApi } from '../../api/customers';
import { useModuleSettings } from '../../context/ModuleSettingsContext';
import { formatDateTimeIN } from '../../lib/formatDate';
import { cn } from '../../lib/cn';
import { Field, Input } from '../../components/ui/Input';
import { EmailSettingsCard } from '../../components/settings/EmailSettingsCard';

/** Which WhatsApp number sends the shop's messages: the shared platform number or its own. */
export function WhatsappSettingsPage() {
  const { t } = useTranslation('settings');
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: org } = useQuery({ queryKey: ['settings', 'organization'], queryFn: settingsApi.getOrganization });
  const wa = org?.whatsapp;
  const [mode, setMode] = useState<'shared' | 'own'>('shared');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [businessAccountId, setBusinessAccountId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [error, setError] = useState('');
  const { hasFeature } = useModuleSettings();
  const waOn = hasFeature('whatsapp');
  const { data: stats } = useQuery({ queryKey: ['notifications', 'stats'], queryFn: () => notificationsApi.stats(), enabled: waOn, retry: false });
  const { data: templates } = useQuery({ queryKey: ['notifications', 'templates'], queryFn: notificationsApi.templates, enabled: waOn, retry: false });
  const { data: recent } = useQuery({ queryKey: ['notifications', 'recent'], queryFn: () => notificationsApi.list({ limit: 6 }), enabled: waOn, retry: false });
  const { data: customersAll } = useQuery({ queryKey: ['customers', 'count-all'], queryFn: () => customersApi.list({ page: 1, limit: 1 }) });
  const { data: customersNo } = useQuery({ queryKey: ['customers', 'count-no-wa'], queryFn: () => customersApi.list({ page: 1, limit: 1, filter: 'no_whatsapp' }) });

  useEffect(() => {
    if (!wa) return;
    setMode(wa.mode);
    setPhoneNumberId(wa.phoneNumberId);
    setBusinessAccountId(wa.businessAccountId);
  }, [wa]);

  const save = useMutation({
    mutationFn: () =>
      settingsApi.updateWhatsapp({
        mode,
        phoneNumberId,
        businessAccountId,
        ...(accessToken ? { accessToken } : {}),
        ...(appSecret ? { appSecret } : {}),
      }),
    onSuccess: () => {
      setAccessToken('');
      setAppSecret('');
      toast(t('whatsapp.saved'), 'success');
      queryClient.invalidateQueries({ queryKey: ['settings', 'organization'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'own' && (!phoneNumberId || (!accessToken && !wa?.hasAccessToken))) {
      setError(t('whatsapp.own_needs'));
      return;
    }
    save.mutate();
  };

  if (!org) return <p className="text-sm text-zinc-500">…</p>;
  const webhookUrl = `${(import.meta.env.VITE_API_URL as string | undefined) ?? `${window.location.origin}/api/v1`}/webhooks/whatsapp`;
  const rows = stats?.rows ?? [];
  const sum = (st: string[]) => rows.filter((r) => st.includes(r.status)).reduce((a, r) => a + r.count, 0);
  const sent = sum(['sent', 'delivered', 'read', 'failed']);
  const delivered = sum(['delivered', 'read']);
  const failed = sum(['failed']);
  const pct = (n: number) => (sent ? `${Math.round((n / sent) * 100)}%` : '—');
  const allCustomers = customersAll?.pagination.total ?? 0;
  const notOpted = customersNo?.pagination.total ?? 0;
  const tplStatus: Record<string, 'green' | 'amber' | 'grey' | 'red'> = { approved: 'green', submitted: 'amber', draft: 'grey', rejected: 'red' };
  const senderCard = (m: 'shared' | 'own', title: string, help: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={mode === m}
      onClick={() => setMode(m)}
      className={cn('rounded-xl border-2 p-4 text-left', mode === m ? 'border-[#C9952B] bg-[#FFFBF0]' : 'border-line bg-white hover:border-navy')}
    >
      <span className="block font-bold text-ink">{title}</span>
      <span className="mt-1 block text-sm text-ink-2">{help}</span>
      {wa?.mode === m && <span className="mt-2 inline-block rounded-full bg-[#E3F2E9] px-2.5 py-0.5 text-xs font-bold text-[#1E5E38]">{t('whatsapp.in_use')}</span>}
    </button>
  );

  return (
    <div className="space-y-5">
      {!org.modules.notifications && (
        <Alert variant="info">
          {t('whatsapp.module_off')}{' '}
          <Link to="/settings/preferences" className="underline">
            {t('nav.preferences')}
          </Link>
        </Alert>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="wa-kpis">
        <Card className="px-[18px] py-4">
          <p className="text-[13px] font-semibold text-ink-2">{t('whatsapp.kpi_from')}</p>
          <p className="mt-1.5 font-display text-xl font-bold text-ink">{wa?.mode === 'own' ? t('whatsapp.own_short') : 'Pawn ERP Alerts'}</p>
          <p className="mt-1 text-xs text-ink-2">{wa?.mode === 'own' ? t('whatsapp.own_kpi_hint') : t('whatsapp.shared_kpi_hint')}</p>
        </Card>
        <Card className="px-[18px] py-4">
          <p className="text-[13px] font-semibold text-ink-2">{t('whatsapp.kpi_sent')}</p>
          <p className="mt-1.5 font-display text-[26px] font-bold tabular-nums text-ink">{sent.toLocaleString('en-IN')}</p>
        </Card>
        <Card className="px-[18px] py-4">
          <p className="text-[13px] font-semibold text-ink-2">{t('whatsapp.kpi_delivered')}</p>
          <p className="mt-1.5 font-display text-[26px] font-bold tabular-nums text-ink">{pct(delivered)}</p>
          <p className="mt-1 text-xs text-ink-2">{t('whatsapp.kpi_failed', { pct: pct(failed) })}</p>
        </Card>
        <Card className="px-[18px] py-4">
          <p className="text-[13px] font-semibold text-ink-2">{t('whatsapp.kpi_opted')}</p>
          <p className="mt-1.5 font-display text-[26px] font-bold tabular-nums text-ink">{(allCustomers - notOpted).toLocaleString('en-IN')}</p>
          <p className="mt-1 text-xs text-ink-2">{t('whatsapp.kpi_not_yet', { count: notOpted })}</p>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <div className="min-w-0 space-y-5">
          <form onSubmit={onSubmit}>
            <Card>
              <h2 className="m-0 text-lg font-bold text-ink">{t('whatsapp.sender_title')}</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2" role="radiogroup">
                {senderCard('shared', t('whatsapp.shared'), t('whatsapp.shared_help'))}
                {senderCard('own', t('whatsapp.own'), t('whatsapp.own_help'))}
              </div>
              {mode === 'own' && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label={t('whatsapp.phone_number_id')} required>
                    <Input value={phoneNumberId} inputMode="numeric" onChange={(e) => setPhoneNumberId(e.target.value.trim())} />
                  </Field>
                  <Field label={t('whatsapp.business_account_id')}>
                    <Input value={businessAccountId} inputMode="numeric" onChange={(e) => setBusinessAccountId(e.target.value.trim())} />
                  </Field>
                  <Field label={t('whatsapp.access_token')} required={!wa?.hasAccessToken} className="sm:col-span-2">
                    <Input type="password" autoComplete="off" value={accessToken} placeholder={wa?.hasAccessToken ? t('whatsapp.stored_keep') : ''} onChange={(e) => setAccessToken(e.target.value)} />
                  </Field>
                  <Field label={t('whatsapp.app_secret')} className="sm:col-span-2">
                    <Input type="password" autoComplete="off" value={appSecret} placeholder={wa?.hasAppSecret ? t('whatsapp.stored_keep') : ''} onChange={(e) => setAppSecret(e.target.value)} />
                  </Field>
                  <p className="text-xs text-ink-2 sm:col-span-2">
                    {t('whatsapp.secrets_encrypted')} {t('whatsapp.webhook')} <code className="break-all">{webhookUrl}</code>
                  </p>
                </div>
              )}
              {error && (
                <div className="mt-3">
                  <Alert>{error}</Alert>
                </div>
              )}
              <Button type="submit" disabled={save.isPending} className="mt-4">
                {t('whatsapp.save')}
              </Button>
            </Card>
          </form>

          <Card className="p-0" data-testid="wa-templates">
            <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('whatsapp.templates_title')}</h2>
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                  <th className="px-5 py-2.5">{t('whatsapp.template')}</th>
                  <th className="px-3 py-2.5">{t('whatsapp.used_for')}</th>
                  <th className="px-3 py-2.5">{t('whatsapp.languages')}</th>
                  <th className="px-5 py-2.5">{t('whatsapp.status')}</th>
                </tr>
              </thead>
              <tbody>
                {(templates ?? []).map((tp) => (
                  <tr key={tp.key} className="border-b border-line last:border-0">
                    <td className="px-5 py-2.5 font-mono text-xs">{tp.key}</td>
                    <td className="px-3 py-2.5">{t(`whatsapp.tpl_${tp.key}`, { defaultValue: tp.key.replace(/_/g, ' ') })}</td>
                    <td className="px-3 py-2.5">{tp.bodyTa ? 'EN · TA' : 'EN'}</td>
                    <td className="px-5 py-2.5">
                      <Badge variant={tplStatus[tp.waStatus] ?? 'grey'}>{t(`whatsapp.tpl_status_${tp.waStatus}`)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-5 py-4">
              <Link to="/notifications?tab=templates" className="flex min-h-11 items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink no-underline hover:no-underline">
                {t('whatsapp.templates_link')}
              </Link>
            </div>
          </Card>

          <EmailSettingsCard email={org.email} />
        </div>

        <div className="space-y-5">
          <Card data-testid="wa-rules">
            <h2 className="m-0 mb-2 text-lg font-bold text-ink">{t('whatsapp.rules_title')}</h2>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-ink-2">{t('whatsapp.rule_interest')}</dt><dd className="text-right font-semibold">{t('whatsapp.rule_interest_v')}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-2">{t('whatsapp.rule_margin')}</dt><dd className="text-right font-semibold">{t('whatsapp.rule_margin_v')}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-2">{t('whatsapp.rule_receipts')}</dt><dd className="text-right font-semibold">{t('whatsapp.rule_receipts_v')}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-2">{t('whatsapp.rule_optin')}</dt><dd className="text-right font-semibold">{t('whatsapp.rule_optin_v')}</dd></div>
            </dl>
          </Card>
          <Card className="p-0" data-testid="wa-recent">
            <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('whatsapp.recent_title')}</h2>
            <table className="mt-2 w-full text-sm">
              <tbody>
                {(recent?.items ?? []).map((m) => (
                  <tr key={m.id} className="border-b border-line last:border-0">
                    <td className="whitespace-nowrap px-5 py-2 text-xs text-ink-2">{formatDateTimeIN(m.createdOn).slice(-8)}</td>
                    <td className="px-2 py-2">{m.recipient.replace(/^(\d{2})\d+(\d{3})$/, '$1•••••$2')}</td>
                    <td className="px-5 py-2 text-ink-2">{t(`whatsapp.tpl_${m.templateKey}`, { defaultValue: m.templateKey ?? '' })}</td>
                  </tr>
                ))}
                {(recent?.items ?? []).length === 0 && (
                  <tr>
                    <td className="px-5 py-4 text-center text-ink-2">{t('whatsapp.recent_none')}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </div>
      </div>
    </div>
  );
}
