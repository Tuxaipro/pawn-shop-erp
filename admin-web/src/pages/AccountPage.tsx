import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { PageTitle } from '../components/Shell';
import { Button } from '../components/ui/Button';
import { Card, CardTitle } from '../components/ui/Card';
import { Field, Input } from '../components/ui/Input';
import { digits, mpinProblem } from '../lib/mpin';

export function AccountPage() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [pin, setPin] = useState({ current: '', next: '', again: '' });
  const pinIssue = pin.next.length === 6 ? mpinProblem(pin.next) ?? (pin.again.length === 6 && pin.again !== pin.next ? 'The two MPINs do not match' : null) : null;
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <PageTitle title="My account" subtitle={`${user?.name} · ${user?.mobile ? `+91 ${user.mobile}` : ''} · ${user?.role}`} />
      <Card>
        <CardTitle>2-step sign-in</CardTitle>
        {user?.totpEnabled ? (
          <p className="mt-2 text-sm text-emerald-700">On. You enter a code from your authenticator app at every sign-in.</p>
        ) : !setup ? (
          <>
            <p className="mt-2 text-sm text-zinc-600">Protects client data and billing if your MPIN leaks. Use Google or Microsoft Authenticator.</p>
            <Button className="mt-3" onClick={async () => setSetup(await api.post('/admin/auth/totp/setup'))}>
              Set up
            </Button>
          </>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="flex items-center gap-4">
              <QRCodeSVG value={setup.uri} size={160} />
              <p className="text-sm text-zinc-600">
                Scan with your authenticator app, or enter this key: <span className="font-mono">{setup.secret}</span>
              </p>
            </div>
            <div className="flex items-end gap-2">
              <Field label="Code from the app" className="w-40">
                <Input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              </Field>
              <Button
                disabled={code.length !== 6}
                onClick={async () => {
                  try {
                    await api.post('/admin/auth/totp/enable', { code });
                    toast('2-step sign-in is on', 'success');
                    setSetup(null);
                    await refresh();
                  } catch (e) {
                    toast((e as Error).message, 'error');
                  }
                }}
              >
                Turn on
              </Button>
            </div>
          </div>
        )}
      </Card>
      <Card>
        <CardTitle>Change MPIN</CardTitle>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Current MPIN">
            <Input type="password" inputMode="numeric" autoComplete="current-password" maxLength={6} value={pin.current} onChange={(e) => setPin({ ...pin, current: digits(e.target.value, 6) })} />
          </Field>
          <Field label="New 6-digit MPIN">
            <Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={pin.next} onChange={(e) => setPin({ ...pin, next: digits(e.target.value, 6) })} />
          </Field>
          <Field label="New MPIN again">
            <Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={pin.again} onChange={(e) => setPin({ ...pin, again: digits(e.target.value, 6) })} />
          </Field>
        </div>
        {pinIssue && <p role="alert" className="mt-2 text-sm font-semibold text-alert">{pinIssue}</p>}
        <Button
          className="mt-3"
          disabled={pin.current.length !== 6 || pin.next.length !== 6 || pin.again !== pin.next || !!pinIssue}
          onClick={async () => {
            try {
              await api.post('/admin/auth/mpin', { current: pin.current, next: pin.next });
              toast('MPIN changed', 'success');
              setPin({ current: '', next: '', again: '' });
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        >
          Save
        </Button>
      </Card>
    </div>
  );
}
