import { FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { authApi } from '../api/auth';
import { ApiError } from '../api/client';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field, Input } from '../components/ui/Input';
import { LanguageSwitcher } from '../components/LanguageSwitcher';

/** The shop code typed last time on the shared address, so staff type it once per device. */
const SHOP_KEY = 'pawn_shop_code';

export function LoginPage() {
  const { t } = useTranslation();
  // On a shop's own sub-domain the shop is known; on the shared address staff type the shop code.
  const hostShopQuery = useQuery({ queryKey: ['host-shop'], queryFn: authApi.hostShop, staleTime: Infinity, retry: false });
  const hostShop = hostShopQuery.data;
  const needsShopCode = hostShopQuery.isFetched && !hostShop;
  const { user, loading, login, loginWithHandoff } = useAuth();
  const navigate = useNavigate();
  const [mobile, setMobile] = useState('');
  const [mpin, setMpin] = useState('');
  const [shop, setShop] = useState(() => localStorage.getItem(SHOP_KEY) ?? '');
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

  const errorText = (err: unknown) => {
    if (!(err instanceof ApiError)) return (err as Error).message;
    if (err.code === 'INVALID_CREDENTIALS') return t('login.wrong');
    if (err.code === 'SHOP_REQUIRED') return t('login.shop_required');
    if (err.code === 'LOGIN_LOCKED') {
      const until = (err.details as { lockedUntil?: string } | undefined)?.lockedUntil;
      const time = until ? new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
      return t('login.locked', { time });
    }
    return err.message;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const shopCode = needsShopCode ? shop.trim().toLowerCase() : undefined;
      await login(mobile, mpin, shopCode);
      if (shopCode) localStorage.setItem(SHOP_KEY, shopCode);
      navigate('/');
    } catch (err) {
      setError(errorText(err));
      setMpin('');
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
          {needsShopCode && (
            <div>
              <Field label={t('login.shop_code')} required>
                <Input
                  data-testid="login-shop"
                  value={shop}
                  onChange={(e) => setShop(e.target.value)}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                />
              </Field>
              <p className="mt-1 text-xs text-zinc-500">{t('login.shop_code_hint')}</p>
            </div>
          )}
          <Field label={t('login.mobile')} required>
            <Input
              data-testid="login-mobile"
              type="tel"
              inputMode="numeric"
              autoComplete="username"
              maxLength={14}
              value={mobile}
              onChange={(e) => setMobile(e.target.value.replace(/[^\d+\s-]/g, ''))}
              required
            />
          </Field>
          <Field label={t('login.mpin')} required>
            <Input
              data-testid="login-mpin"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              pattern="\d{6}"
              maxLength={6}
              placeholder={t('login.mpin_hint')}
              value={mpin}
              onChange={(e) => setMpin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
            />
          </Field>
          {error && (
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={submitting || mpin.length !== 6} data-testid="login-submit">
            {t('actions.login')}
          </Button>
        </form>
        <p className="mt-4 text-center text-xs text-zinc-500">{t('login.forgot')}</p>
      </Card>
    </div>
  );
}
