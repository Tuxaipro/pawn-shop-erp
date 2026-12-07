import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { PageTitle } from '../components/Shell';
import { Button } from '../components/ui/Button';
import { Card, CardTitle } from '../components/ui/Card';
import { Field, Input } from '../components/ui/Input';

export function AccountPage() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <PageTitle title="My account" subtitle={`${user?.name} · ${user?.email} · ${user?.role}`} />
      <Card>
        <CardTitle>2-step sign-in</CardTitle>
        {user?.totpEnabled ? (
          <p className="mt-2 text-sm text-emerald-700">On. You enter a code from your authenticator app at every sign-in.</p>
        ) : !setup ? (
          <>
            <p className="mt-2 text-sm text-zinc-600">Protects client data and billing if your password leaks. Use Google or Microsoft Authenticator.</p>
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
        <CardTitle>Change password</CardTitle>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Current password">
            <Input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          </Field>
          <Field label="New password (10+ characters)">
            <Input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          </Field>
        </div>
        <Button
          className="mt-3"
          disabled={pw.next.length < 10 || !pw.current}
          onClick={async () => {
            try {
              await api.post('/admin/auth/password', pw);
              toast('Password changed', 'success');
              setPw({ current: '', next: '' });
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
