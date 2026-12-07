import { FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { authApi } from '../api/auth';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field, Input } from '../components/ui/Input';
import { LanguageSwitcher } from '../components/LanguageSwitcher';

export function LoginPage() {
  const { t } = useTranslation();
  // On a shop's own sub-domain, show which shop this sign-in is for.
  const { data: hostShop } = useQuery({ queryKey: ['host-shop'], queryFn: authApi.hostShop, staleTime: Infinity, retry: false });
  const { user, loading, login, loginWithHandoff } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('admin@pawn.local');
  const [password, setPassword] = useState('admin123');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // A one-time link from signup or support: /login#handoff=<code> (the fragment never reaches a server log).
  const handled = useRef(false);
  useEffect(() => {
    const code = new URLSearchParams(window.location.hash.slice(1)).get('handoff');
    if (!code || handled.current) return;
    handled.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    setSubmitting(true);
    loginWithHandoff(code)
      .then(() => navigate('/', { replace: true }))
      .catch((err: Error) => setError(err.message))
      .finally(() => setSubmitting(false));
  }, [loginWithHandoff, navigate]);

  if (!loading && user && !submitting) return <Navigate to="/" replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-100 px-4">
      <div className="absolute right-4 top-4">
        <LanguageSwitcher languages={hostShop?.languages ?? ['en', 'ta']} />
      </div>
      <Card className="w-full max-w-md">
        <h1 className="text-xl font-semibold text-zinc-950">{t('login.title')}</h1>
        {hostShop && <p className="mt-1 text-sm text-zinc-600">{t('login.shop', { shop: hostShop.name })}</p>}
        <form onSubmit={onSubmit} className="mt-6 space-y-4" data-testid="login-form">
          <Field label={t('login.email')} required>
            <Input
              data-testid="login-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>
          <Field label={t('login.password')} required>
            <Input
              data-testid="login-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" className="w-full" disabled={submitting} data-testid="login-submit">
            {t('actions.login')}
          </Button>
        </form>
        <p className="mt-4 text-center text-xs text-zinc-500">admin@pawn.local / admin123</p>
      </Card>
    </div>
  );
}
