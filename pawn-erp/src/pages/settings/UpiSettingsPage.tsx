import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { upiApi } from '../../api/upi';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input, Select } from '../../components/ui/Input';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';

/** Each branch's own UPI ID: customers pay straight into the shop's account (no gateway fee). */
export function UpiSettingsPage() {
  const { t } = useTranslation('upi');
  const toast = useToast();
  const queryClient = useQueryClient();
  const { branchId, branches } = useBranch();
  const [target, setTarget] = useState(branchId);
  useEffect(() => setTarget(branchId), [branchId]);
  const { data } = useQuery({ queryKey: ['upi', 'settings', target], queryFn: () => upiApi.settings(target) });
  const [vpa, setVpa] = useState('');
  const [payee, setPayee] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!data) return;
    setVpa(data.upiVpa ?? '');
    setPayee(data.upiPayeeName ?? '');
    setEnabled(data.upiEnabled);
  }, [data]);
  const save = useMutation({
    mutationFn: () => upiApi.saveSettings(target, { upiVpa: vpa, upiPayeeName: payee, upiEnabled: enabled }),
    onSuccess: () => {
      toast(t('settings.saved'), 'success');
      queryClient.invalidateQueries({ queryKey: ['upi'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const valid = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(vpa.trim());
  return (
    <form
      className="max-w-2xl space-y-6"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setError('');
        save.mutate();
      }}
    >
      <Card className="p-4">
        <CardTitle>{t('settings.title')}</CardTitle>
        <p className="mt-1 text-sm text-zinc-600">{t('settings.help')}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {branches.length > 1 && (
            <Field label={t('settings.branch')} className="sm:col-span-2">
              <div className="w-60">
                <Select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </div>
            </Field>
          )}
          <Field label={t('settings.vpa')} required>
            <Input value={vpa} onChange={(e) => setVpa(e.target.value)} placeholder="shopname@okhdfcbank" data-testid="upi-vpa" />
          </Field>
          <Field label={t('settings.payee')} required>
            <Input value={payee} onChange={(e) => setPayee(e.target.value)} maxLength={50} />
          </Field>
        </div>
        <label className="mt-4 flex items-start gap-2 text-sm text-zinc-700">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>
            {t('settings.enabled')}
            <span className="block text-xs text-zinc-500">{t('settings.enabled_hint')}</span>
          </span>
        </label>
        {valid && payee.trim() && (
          <div className="mt-4 flex items-center gap-4 rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-950/5">
            <QRCodeSVG value={`upi://pay?pa=${encodeURIComponent(vpa.trim().toLowerCase())}&pn=${encodeURIComponent(payee.trim())}&am=1.00&cu=INR&tn=Test`} size={96} />
            <p className="text-xs text-zinc-600">{t('settings.test_hint')}</p>
          </div>
        )}
      </Card>
      <Alert variant="info">{t('settings.rule')}</Alert>
      {error && <Alert>{error}</Alert>}
      <Button type="submit" disabled={save.isPending || (enabled && (!valid || !payee.trim()))}>
        {t('settings.save')}
      </Button>
    </form>
  );
}
