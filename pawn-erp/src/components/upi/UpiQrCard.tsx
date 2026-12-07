import { FormEvent, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { upiApi, type PaymentIntent } from '../../api/upi';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input } from '../ui/Input';
import { useToast } from '../../context/ToastContext';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Enter the UTR from the shop's bank app; never accept a screenshot. */
export function ConfirmBox({ intent, onDone }: { intent: PaymentIntent; onDone: () => void }) {
  const { t } = useTranslation('upi');
  const toast = useToast();
  const [utr, setUtr] = useState(intent.customerUtr ?? '');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const confirm = useMutation({
    mutationFn: () => upiApi.confirm(intent.id, utr),
    onSuccess: () => {
      toast(t('confirmed_toast', { amount: inr(intent.amount) }), 'success');
      onDone();
    },
    onError: (e: Error) => setError(e.message),
  });
  const reject = useMutation({
    mutationFn: () => upiApi.reject(intent.id, reason),
    onSuccess: () => {
      toast(t('rejected_toast'), 'info');
      onDone();
    },
    onError: (e: Error) => setError(e.message),
  });

  if (rejecting) {
    return (
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim()) reject.mutate();
        }}
      >
        <div className="w-60">
          <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('reject_reason')} maxLength={300} />
        </div>
        <Button type="submit" variant="danger" disabled={!reason.trim() || reject.isPending}>
          {t('reject')}
        </Button>
        <Button type="button" variant="plain" onClick={() => setRejecting(false)}>
          ×
        </Button>
        {error && <p className="w-full text-sm text-red-600">{error}</p>}
      </form>
    );
  }
  return (
    <form
      className="space-y-2"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setError('');
        confirm.mutate();
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-56">
          <Input
            value={utr}
            onChange={(e) => setUtr(e.target.value)}
            placeholder={t('utr_placeholder')}
            aria-label={t('utr')}
            data-testid={`utr-${intent.id}`}
          />
        </div>
        <Button type="submit" disabled={utr.trim().length < 6 || confirm.isPending} data-testid={`confirm-${intent.id}`}>
          {t('confirm')}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setRejecting(true)}>
          {t('reject')}
        </Button>
      </div>
      <p className="text-xs text-zinc-500">{t('check_bank')}</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  );
}

export function QrCard({ intent, onDone }: { intent: PaymentIntent; onDone: () => void }) {
  const { t } = useTranslation('upi');
  return (
    <Card className="p-4">
      <div className="flex flex-wrap gap-6">
        {intent.upiLink && (
          <div className="rounded-xl bg-white p-3 ring-1 ring-zinc-950/10" data-testid="upi-qr">
            <QRCodeSVG value={intent.upiLink} size={208} level="M" />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="text-3xl font-semibold tabular-nums text-zinc-950">{inr(intent.amount)}</div>
          <div className="text-sm text-zinc-600">
            {t(`purpose.${intent.purpose}`)} · {t('receipt')} {intent.receiptNo} · {intent.customerName}
          </div>
          <div className="text-sm text-zinc-600">
            {t('pays_to')} <span className="font-medium text-zinc-950">{intent.payeeVpa}</span> ({intent.payeeName})
          </div>
          <div className="text-xs text-zinc-500">
            {t('ref')} <span className="font-mono">{intent.refCode}</span> · {t('valid_today')}
          </div>
          <div className="pt-2">
            <ConfirmBox intent={intent} onDone={onDone} />
          </div>
        </div>
      </div>
    </Card>
  );
}

