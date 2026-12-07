import { FormEvent, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth, type AdminUser } from '../lib/auth';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field, Input } from '../components/ui/Input';
import { digits } from '../lib/mpin';

type LoginResult = { token: string; user: AdminUser } | { totpRequired: true; pendingToken: string };

export function LoginPage() {
  const { user, signIn } = useAuth();
  const [mobile, setMobile] = useState('');
  const [mpin, setMpin] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (pending) {
        const r = await api.post<{ token: string; user: AdminUser }>('/admin/auth/login/totp', { pendingToken: pending, code });
        signIn(r.token, r.user);
      } else {
        const r = await api.post<LoginResult>('/admin/auth/login', { mobile, mpin });
        if ('totpRequired' in r) setPending(r.pendingToken);
        else signIn(r.token, r.user);
      }
    } catch (err) {
      setError((err as Error).message);
      setMpin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-navy px-4">
      <Card className="w-full max-w-sm !px-7 !py-7">
        <div className="flex items-center gap-2.5">
          <span className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-gold font-display text-lg font-bold text-navy">P</span>
          <div>
            <h1 className="m-0 font-display text-xl font-bold">Pawn ERP Admin</h1>
            <p className="text-xs text-ink-2">Cyberzio · control plane · team only</p>
          </div>
        </div>
        <form onSubmit={submit} className="mt-6 space-y-4">
          {!pending ? (
            <>
              <Field label="Mobile number" required>
                <Input type="tel" inputMode="numeric" autoComplete="username" placeholder="10-digit mobile number" value={mobile} onChange={(e) => setMobile(e.target.value)} required />
              </Field>
              <Field label="6-digit MPIN" required>
                <Input
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  maxLength={6}
                  value={mpin}
                  onChange={(e) => setMpin(digits(e.target.value, 6))}
                  required
                />
              </Field>
            </>
          ) : (
            <Field label="6-digit code from your authenticator app" required>
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
            </Field>
          )}
          {error && <p role="alert" className="text-sm font-semibold text-alert">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy || (!pending && mpin.length !== 6)}>
            {pending ? 'Verify' : 'Sign in'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
