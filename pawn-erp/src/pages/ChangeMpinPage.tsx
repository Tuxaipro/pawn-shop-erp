import { FormEvent, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { authApi } from '../api/auth';
import { mpinOk } from '../lib/mpin';
import { PageHeader } from '../components/PageHeader';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field, Input } from '../components/ui/Input';

function PinBox({ value, onChange, testId }: { value: string; onChange: (v: string) => void; testId: string }) {
  return (
    <Input
      data-testid={testId}
      type="password"
      inputMode="numeric"
      autoComplete="off"
      maxLength={6}
      className="font-mono tracking-widest"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      required
    />
  );
}

/** Any signed-in staff member changes their own MPIN. */
export function ChangeMpinPage() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const save = useMutation({
    mutationFn: () => authApi.changeOwnMpin(current, next),
    onSuccess: () => {
      setDone(true);
      setCurrent('');
      setNext('');
      setAgain('');
    },
    onError: (e: Error) => setError(e.message),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setDone(false);
    if (!mpinOk(next)) return setError(t('mpin.rules'));
    if (next !== again) return setError(t('mpin.mismatch'));
    save.mutate();
  };

  return (
    <div>
      <PageHeader title={t('mpin.title')} subtitle={t('mpin.rules')} />
      <Card className="max-w-md p-4">
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label={t('mpin.current')} required>
            <PinBox value={current} onChange={setCurrent} testId="mpin-current" />
          </Field>
          <Field label={t('mpin.new')} required>
            <PinBox value={next} onChange={setNext} testId="mpin-new" />
          </Field>
          <Field label={t('mpin.confirm')} required>
            <PinBox value={again} onChange={setAgain} testId="mpin-again" />
          </Field>
          {error && <Alert>{error}</Alert>}
          {done && <Alert variant="info">{t('mpin.saved')}</Alert>}
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? t('loading') : t('mpin.save')}
          </Button>
        </form>
      </Card>
    </div>
  );
}
