import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { settingsApi, type EmailSettings } from '../../api/settings';
import { useToast } from '../../context/ToastContext';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Card, CardTitle } from '../ui/Card';
import { Field, Input } from '../ui/Input';

const PORTS = [587, 465, 2525, 25];

/**
 * Email copies of customer messages. Shared: our mail server sends with the shop's name and
 * replies go to the shop's address. Own: the shop's mail provider (SMTP).
 */
export function EmailSettingsCard({ email }: { email: EmailSettings | undefined }) {
  const { t } = useTranslation('settings');
  const toast = useToast();
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState<'shared' | 'own'>('shared');
  const [from, setFrom] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [testTo, setTestTo] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!email) return;
    setEnabled(email.enabled);
    setMode(email.mode);
    setFrom(email.from);
    setSmtpHost(email.smtpHost);
    setSmtpPort(email.smtpPort || 587);
    setSmtpUser(email.smtpUser);
  }, [email]);

  const save = useMutation({
    mutationFn: () =>
      settingsApi.updateEmail({
        enabled,
        mode,
        from,
        ...(mode === 'own' ? { smtpHost, smtpPort, smtpUser, ...(smtpPassword ? { smtpPassword } : {}) } : {}),
      }),
    onSuccess: () => {
      setSmtpPassword('');
      toast(t('email.saved'), 'success');
      qc.invalidateQueries({ queryKey: ['settings', 'organization'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const test = useMutation({
    mutationFn: () => settingsApi.testEmail(testTo),
    onSuccess: () => toast(t('email.test_sent', { to: testTo }), 'success'),
    onError: (e: Error) => setError(e.message),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'own' && (!smtpHost || !from)) {
      setError(t('email.own_needs'));
      return;
    }
    save.mutate();
  };

  return (
    <form onSubmit={onSubmit} className="max-w-2xl space-y-4">
      <Card className="p-4">
        <CardTitle>{t('email.title')}</CardTitle>
        <p className="mt-1 text-sm text-zinc-600">{t('email.intro')}</p>
        <label className="mt-3 flex items-center gap-2 text-sm font-medium text-zinc-950">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {t('email.enabled')}
        </label>
        {enabled && (
          <div className="mt-4 space-y-3 text-sm">
            <label className="flex items-start gap-2">
              <input type="radio" name="email-mode" className="mt-0.5" checked={mode === 'shared'} onChange={() => setMode('shared')} />
              <span>
                <span className="font-medium text-zinc-950">{t('email.shared')}</span>
                <span className="block text-zinc-600">{t('email.shared_help')}</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="email-mode" className="mt-0.5" checked={mode === 'own'} onChange={() => setMode('own')} />
              <span>
                <span className="font-medium text-zinc-950">{t('email.own')}</span>
                <span className="block text-zinc-600">{t('email.own_help')}</span>
              </span>
            </label>
            <Field label={mode === 'own' ? t('email.from') : t('email.reply_to')} required={mode === 'own'}>
              <Input type="email" value={from} onChange={(e) => setFrom(e.target.value.trim())} placeholder="shop@example.com" />
            </Field>
            {mode === 'own' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('email.smtp_host')} required>
                  <Input value={smtpHost} onChange={(e) => setSmtpHost(e.target.value.trim())} placeholder="smtp.gmail.com" />
                </Field>
                <Field label={t('email.smtp_port')}>
                  <select
                    className="h-10 w-full rounded-lg border border-line-2 bg-white px-3 text-sm"
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(Number(e.target.value))}
                  >
                    {PORTS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('email.smtp_user')}>
                  <Input value={smtpUser} autoComplete="off" onChange={(e) => setSmtpUser(e.target.value.trim())} />
                </Field>
                <Field label={t('email.smtp_password')}>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={smtpPassword}
                    placeholder={email?.hasSmtpPassword ? t('whatsapp.stored_keep') : ''}
                    onChange={(e) => setSmtpPassword(e.target.value)}
                  />
                </Field>
                <p className="text-xs text-zinc-500 sm:col-span-2">{t('email.password_note')}</p>
              </div>
            )}
            <p className="text-xs text-zinc-500">{t('email.what_is_sent')}</p>
          </div>
        )}
      </Card>
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap items-end gap-3">
        <Button type="submit" disabled={save.isPending}>
          {t('email.save')}
        </Button>
        {email?.enabled && (
          <>
            <Field label={t('email.test_to')} className="min-w-[220px]">
              <Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value.trim())} />
            </Field>
            <Button type="button" variant="secondary" disabled={!testTo || test.isPending} onClick={() => test.mutate()}>
              {t('email.test')}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
