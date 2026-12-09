import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Outlet, useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { authApi } from '../../api/auth';
import { portalApi, portalToken, setPortalToken, type PortalLoan } from '../../api/portal';
import type { UpiPurpose } from '../../api/upi';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { formatDateIN } from '../../lib/formatDate';
import { cn } from '../../lib/cn';
import { PORTAL_FALLBACK_POLL_MS, usePortalLiveUpdates } from '../../lib/portalLiveUpdates';
import { describeStatementEvent, downloadStatementCsv, inr as inrPaise, printStatement } from '../../lib/statementExport';
import { todayInIndia } from '../../lib/todayIndia';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const isPhone = () => /Android|iPhone|iPad/i.test(navigator.userAgent);

/**
 * The shop comes from the URL (/p/<shop>) or, on a shop's own sub-domain, from the host
 * (/p). `base` is the portal's path prefix for links.
 */
function useShop() {
  const { shop: fromUrl } = useParams();
  const host = useQuery({ queryKey: ['host-shop'], queryFn: authApi.hostShop, enabled: !fromUrl, staleTime: Infinity, retry: false });
  const shop = fromUrl ?? host.data?.slug ?? '';
  const base = fromUrl ? `/p/${fromUrl}` : '/p';
  const info = useQuery({ queryKey: ['portal', shop, 'info'], queryFn: () => portalApi.info(shop), retry: false, enabled: !!shop });
  const missing = !fromUrl && (host.isError || (host.isSuccess && !host.data));
  return { shop, base, info, ready: !!shop, missing };
}

/** Mobile-first frame for the customer portal (no staff menu). */
export function PortalLayout() {
  const { t } = useTranslation('portal');
  const { shop, info, ready, missing } = useShop();
  // Live updates for the signed-in customer (their own loans and payments only).
  usePortalLiveUpdates(shop, shop ? portalToken(shop) : null);
  if (info.isError || missing) {
    return (
      <div className="mx-auto max-w-md p-6 text-center text-sm text-zinc-600">{t('not_found')}</div>
    );
  }
  return (
    <div className="min-h-screen bg-zinc-100">
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            {info.data?.logoUrl ? (
              <img src={info.data.logoUrl} alt="" className="h-8 w-8 rounded object-contain" />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-950 text-sm font-bold text-white">
                {(info.data?.shopName ?? 'P').charAt(0)}
              </span>
            )}
            <span className="font-semibold text-zinc-950">{info.data?.shopName ?? '…'}</span>
          </div>
          <LanguageSwitcher languages={info.data?.languages ?? ['en', 'ta']} />
        </div>
      </header>
      <main className="mx-auto max-w-md px-4 py-5">{ready ? <Outlet /> : null}</main>
    </div>
  );
}

export function PortalLoginPage() {
  const { t } = useTranslation('portal');
  const { shop, base } = useShop();
  const navigate = useNavigate();
  const [mobile, setMobile] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'mobile' | 'code'>('mobile');
  const [error, setError] = useState('');
  const request = useMutation({
    mutationFn: () => portalApi.requestOtp(shop, mobile),
    onSuccess: () => {
      setStep('code');
      setError('');
    },
    onError: (e: Error) => setError(e.message),
  });
  const verify = useMutation({
    mutationFn: () => portalApi.verify(shop, mobile, code),
    onSuccess: (r) => {
      setPortalToken(shop, r.token, r.expiresInMinutes);
      navigate(`${base}/loans`, { replace: true });
    },
    onError: (e: Error) => setError(e.message),
  });
  if (portalToken(shop)) return <Navigate to={`${base}/loans`} replace />;
  return (
    <div className="space-y-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-zinc-950/5">
      <h1 className="text-xl font-semibold text-zinc-950">{t('login_title')}</h1>
      {step === 'mobile' ? (
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            request.mutate();
          }}
        >
          <label className="block text-sm font-medium text-zinc-700" htmlFor="pm">
            {t('mobile')}
          </label>
          <Input id="pm" type="tel" inputMode="numeric" autoComplete="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="98xxxxxxxx" data-testid="portal-mobile" />
          <Button type="submit" className="w-full py-3" disabled={request.isPending || mobile.replace(/\D/g, '').length < 10}>
            {t('send_code')}
          </Button>
          <p className="text-xs text-zinc-500">{t('code_hint')}</p>
        </form>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            verify.mutate();
          }}
        >
          <p className="text-sm text-zinc-600">{t('code_sent', { mobile })}</p>
          <label className="block text-sm font-medium text-zinc-700" htmlFor="pc">
            {t('code')}
          </label>
          <Input id="pc" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} data-testid="portal-code" />
          <Button type="submit" className="w-full py-3" disabled={verify.isPending || code.length !== 6}>
            {t('sign_in')}
          </Button>
          <button type="button" className="w-full text-sm text-zinc-500 underline" onClick={() => setStep('mobile')}>
            {t('change_number')}
          </button>
        </form>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

function RequireCustomer({ children }: { children: React.ReactNode }) {
  const { shop, base } = useShop();
  if (!portalToken(shop)) return <Navigate to={base} replace />;
  return <>{children}</>;
}

function LoanCard({ loan, shop, base }: { loan: PortalLoan; shop: string; base: string }) {
  const { t } = useTranslation('portal');
  const navigate = useNavigate();
  const [part, setPart] = useState('');
  const [showPart, setShowPart] = useState(false);
  const [error, setError] = useState('');
  const pay = useMutation({
    mutationFn: (v: { purpose: UpiPurpose; amount?: number }) => portalApi.pay(shop, loan.id, v.purpose, v.amount),
    onSuccess: (i) => navigate(`${base}/pay/${i.id}`),
    onError: (e: Error) => setError(e.message),
  });
  const ticket = useMutation({
    mutationFn: () => portalApi.ticket(shop, loan.id),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pawn-ticket-${loan.receiptNo}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <article className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-950/5" data-testid={`portal-loan-${loan.id}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm text-zinc-500">
            {t('receipt')} {loan.receiptNo}
          </div>
          <div className="mt-0.5 text-sm text-zinc-700">{loan.items.join(', ')}</div>
        </div>
        <span
          className={cn(
            'rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
            loan.awaitingRelease
              ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
              : loan.overdue
                ? 'bg-red-50 text-red-700 ring-red-200'
                : 'bg-zinc-50 text-zinc-600 ring-zinc-200'
          )}
        >
          {loan.awaitingRelease ? t('ready_release') : loan.overdue ? t('overdue') : t('open')}
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <div>
          <dt className="text-zinc-500">{t('loan')}</dt>
          <dd className="font-medium tabular-nums text-zinc-950">{inr(loan.loanAmount)}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">{t('renew_by')}</dt>
          <dd className="font-medium text-zinc-950">{formatDateIN(loan.renewalDate)}</dd>
        </div>
        {loan.open && (
          <>
            <div>
              <dt className="text-zinc-500">{t('interest_today')}</dt>
              <dd className="font-medium tabular-nums text-zinc-950">{inr(loan.interestDue)}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">{t('close_amount')}</dt>
              <dd className="font-medium tabular-nums text-zinc-950">{inr(loan.closureAmount)}</dd>
            </div>
          </>
        )}
      </dl>
      {loan.awaitingRelease && <p className="mt-3 text-sm text-emerald-800">{t('release_hint', { branch: loan.branchName })}</p>}
      {loan.open && loan.canPayUpi && (
        <div className="mt-4 space-y-2">
          {loan.interestDue > 0 && (
            <Button className="w-full py-3" onClick={() => pay.mutate({ purpose: 'interest' })} disabled={pay.isPending} data-testid={`pay-interest-${loan.id}`}>
              {t('pay_interest', { amount: inr(loan.interestDue) })}
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" className="py-3" onClick={() => setShowPart((v) => !v)}>
              {t('pay_part')}
            </Button>
            <Button variant="secondary" className="py-3" onClick={() => pay.mutate({ purpose: 'closure' })} disabled={pay.isPending}>
              {t('pay_close')}
            </Button>
          </div>
          {showPart && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                pay.mutate({ purpose: 'part_payment', amount: Number(part) });
              }}
            >
              <Input type="number" inputMode="numeric" min={1} value={part} onChange={(e) => setPart(e.target.value)} placeholder={t('amount')} aria-label={t('amount')} />
              <Button type="submit" disabled={!(Number(part) > 0) || pay.isPending}>
                {t('next')}
              </Button>
            </form>
          )}
        </div>
      )}
      {loan.open && !loan.canPayUpi && <p className="mt-3 text-xs text-zinc-500">{t('pay_at_branch', { branch: loan.branchName })}</p>}
      <button
        type="button"
        className="mt-3 text-sm font-semibold text-navy underline"
        disabled={ticket.isPending}
        onClick={() => ticket.mutate()}
        data-testid={`ticket-${loan.id}`}
      >
        {ticket.isPending ? t('ticket_downloading') : t('ticket_download')}
      </button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </article>
  );
}

export function PortalLoansPage() {
  const { t } = useTranslation('portal');
  const { shop, base } = useShop();
  const navigate = useNavigate();
  // The live stream refreshes these; the slow poll is the fallback.
  const loans = useQuery({ queryKey: ['portal', shop, 'loans'], queryFn: () => portalApi.loans(shop), refetchInterval: PORTAL_FALLBACK_POLL_MS });
  const payments = useQuery({ queryKey: ['portal', shop, 'payments'], queryFn: () => portalApi.payments(shop), refetchInterval: PORTAL_FALLBACK_POLL_MS });
  useEffect(() => {
    if ((loans.error as { status?: number } | null)?.status === 401) navigate(base, { replace: true });
  }, [loans.error, navigate, shop]);
  return (
    <RequireCustomer>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold text-zinc-950">{t('my_loans')}</h1>
          <div className="flex items-center gap-4">
            <Link to={`${base}/statement`} className="text-sm font-semibold text-navy underline" data-testid="portal-statement-link">
              {t('statement')}
            </Link>
            <button
              type="button"
              className="text-sm text-zinc-500 underline"
              onClick={() => {
                setPortalToken(shop, null);
                navigate(base);
              }}
            >
              {t('sign_out')}
            </button>
          </div>
        </div>
        {loans.isLoading && <p className="text-sm text-zinc-500">…</p>}
        {loans.data?.length === 0 && <p className="text-sm text-zinc-500">{t('no_loans')}</p>}
        {loans.data?.map((l) => <LoanCard key={l.id} loan={l} shop={shop} base={base} />)}
        {!!payments.data?.length && (
          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-950/5">
            <h2 className="text-sm font-semibold text-zinc-950">{t('payments')}</h2>
            <ul className="mt-2 divide-y divide-zinc-100 text-sm">
              {payments.data.slice(0, 10).map((p) => (
                <li key={p.id} className="flex justify-between py-2">
                  <span>
                    {t(`purpose.${p.purpose}`)} · {p.receiptNo}
                  </span>
                  <span className="tabular-nums">
                    {inr(p.amount)} · <span className="text-zinc-500">{t(`status.${p.status}`)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </RequireCustomer>
  );
}

export function PortalPayPage() {
  const { t } = useTranslation('portal');
  const { shop, base } = useShop();
  const { intentId = '' } = useParams();
  const queryClient = useQueryClient();
  const [utr, setUtr] = useState('');
  const [error, setError] = useState('');
  const intent = useQuery({
    queryKey: ['portal', shop, 'intent', intentId],
    queryFn: () => portalApi.intent(shop, Number(intentId)),
    // The live stream tells us when the shop confirms; the slow poll is the fallback.
    refetchInterval: (q) => (q.state.data?.status === 'submitted' ? PORTAL_FALLBACK_POLL_MS : false),
  });
  const paid = useMutation({
    mutationFn: () => portalApi.paid(shop, Number(intentId), utr.trim() || undefined),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['portal', shop] }),
    onError: (e: Error) => setError(e.message),
  });
  const i = intent.data;
  return (
    <RequireCustomer>
      <div className="space-y-4">
        <Link to={`${base}/loans`} className="text-sm text-zinc-500">
          ← {t('my_loans')}
        </Link>
        {i && (
          <div className="space-y-4 rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-zinc-950/5">
            <div className="text-sm text-zinc-500">
              {t(`purpose.${i.purpose}`)} · {t('receipt')} {i.receiptNo}
            </div>
            <div className="text-4xl font-semibold tabular-nums text-zinc-950">{inr(i.amount)}</div>
            {i.status === 'created' && i.upiLink && (
              <>
                {isPhone() ? (
                  <a href={i.upiLink} className="block rounded-lg bg-zinc-950 px-4 py-3 text-base font-semibold text-white no-underline" data-testid="open-upi-app">
                    {t('open_upi_app')}
                  </a>
                ) : null}
                <div className="flex justify-center" data-testid="portal-qr">
                  <QRCodeSVG value={i.upiLink} size={220} level="M" />
                </div>
                <p className="text-sm text-zinc-600">{t('pays_direct', { shop: i.payeeName ?? '' })}</p>
                <p className="text-xs text-zinc-500">{t('valid_today')}</p>
                <form
                  className="space-y-2 border-t border-zinc-100 pt-4 text-left"
                  onSubmit={(e) => {
                    e.preventDefault();
                    paid.mutate();
                  }}
                >
                  <label htmlFor="putr" className="block text-sm font-medium text-zinc-700">
                    {t('utr_optional')}
                  </label>
                  <Input id="putr" value={utr} onChange={(e) => setUtr(e.target.value)} inputMode="numeric" />
                  <Button type="submit" className="w-full py-3" disabled={paid.isPending} data-testid="portal-paid">
                    {t('i_paid')}
                  </Button>
                </form>
              </>
            )}
            {i.status === 'submitted' && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t('submitted')}</p>}
            {i.status === 'confirmed' && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{t('confirmed')}</p>}
            {i.status === 'rejected' && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{t('rejected', { reason: i.rejectReason ?? '' })}</p>}
            {i.status === 'expired' && <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-700">{t('expired')}</p>}
            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>
        )}
      </div>
    </RequireCustomer>
  );
}

/** The signed-in customer's statement of account: date range, CSV download and print. */
export function PortalStatementPage() {
  const { t } = useTranslation('portal');
  const { t: tc } = useTranslation('customer');
  const { shop, base } = useShop();
  const navigate = useNavigate();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayInIndia());
  // The customer comes from the portal token on the server; only the dates are sent.
  const statement = useQuery({
    queryKey: ['portal', shop, 'statement', from, to],
    queryFn: () => portalApi.statement(shop, { from: from || undefined, to: to || undefined }),
  });
  useEffect(() => {
    if ((statement.error as { status?: number } | null)?.status === 401) navigate(base, { replace: true });
  }, [statement.error, navigate, base]);
  const s = statement.data;
  const outstanding = s?.openLoans.reduce((a, l) => a + l.payableToday, 0) ?? 0;
  return (
    <RequireCustomer>
      <div className="space-y-4">
        <Link to={`${base}/loans`} className="text-sm text-zinc-500">
          ← {t('my_loans')}
        </Link>
        <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-950/5" data-testid="portal-statement">
          <div>
            <h1 className="text-xl font-semibold text-zinc-950">{t('statement')}</h1>
            <p className="mt-1 text-sm text-zinc-600">{t('statement_subtitle')}</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm text-zinc-700">
              {tc('statement.from')}
              <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="block text-sm text-zinc-700">
              {tc('statement.to')}
              <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <p className="text-xs text-zinc-500">{tc('statement.from_hint')}</p>
          {s && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" className="py-3" onClick={() => downloadStatementCsv(tc, s)} data-testid="portal-statement-csv">
                {tc('statement.csv')}
              </Button>
              <Button variant="secondary" className="py-3" onClick={() => printStatement(tc, s)}>
                {tc('statement.print')}
              </Button>
            </div>
          )}
        </section>

        {statement.isLoading && <p className="text-sm text-zinc-500">{tc('statement.loading')}</p>}
        {statement.error && <p className="text-sm text-red-600">{(statement.error as Error).message}</p>}

        {s && (
          <>
            <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-950/5">
              <div className="flex justify-between border-b border-zinc-100 pb-2 text-sm font-semibold">
                <span>
                  {formatDateIN(s.from)} · {tc('statement.opening')}
                </span>
                <span className="tabular-nums">{inrPaise(s.openingBalance)}</span>
              </div>
              {s.events.length === 0 && <p className="py-4 text-center text-sm text-zinc-500">{tc('statement.empty')}</p>}
              <ul className="divide-y divide-zinc-100 text-sm">
                {s.events.map((e, i) => (
                  <li key={`${e.loanId}-${e.type}-${i}`} className="py-2">
                    <div className="flex justify-between gap-3">
                      <span className="text-zinc-500">
                        {formatDateIN(e.date)} · {tc('statement.col_receipt')} {e.invoiceNo}
                      </span>
                      <span className="whitespace-nowrap text-right tabular-nums">
                        {e.debit ? <span title={tc('statement.col_debit')}>{inrPaise(e.debit)}</span> : null}
                        {e.credit ? (
                          <span className="text-emerald-700" title={tc('statement.col_credit')}>
                            {inrPaise(e.credit)}
                          </span>
                        ) : null}
                      </span>
                    </div>
                    <div className="mt-0.5 flex justify-between gap-3">
                      <span className="text-zinc-700">{describeStatementEvent(tc, e)}</span>
                      <span className="whitespace-nowrap tabular-nums text-zinc-500">{inrPaise(e.balance)}</span>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-semibold">
                <span>
                  {formatDateIN(s.to)} · {tc('statement.closing')}
                </span>
                <span className="tabular-nums">{inrPaise(s.closingBalance)}</span>
              </div>
              <p className="mt-2 text-xs text-zinc-500">{tc('statement.legend')}</p>
            </section>

            <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-950/5">
              <h2 className="text-sm font-semibold text-zinc-950">{tc('statement.summary_title')}</h2>
              <dl className="mt-2 space-y-1.5 text-sm">
                <SumRow k={tc('statement.borrowed')} v={inrPaise(s.totals.borrowed)} />
                <SumRow k={tc('statement.repaid')} v={inrPaise(s.totals.repaid)} />
                <SumRow k={tc('statement.principal_repaid')} v={inrPaise(s.totals.principalRepaid)} />
                <SumRow k={tc('statement.interest_paid')} v={inrPaise(s.totals.interestPaid)} />
                {s.totals.fees > 0 && <SumRow k={tc('statement.fees')} v={inrPaise(s.totals.fees)} />}
                {s.totals.refunded > 0 && <SumRow k={tc('statement.refunded')} v={inrPaise(s.totals.refunded)} />}
              </dl>
            </section>

            <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-950/5">
              <h2 className="text-sm font-semibold text-zinc-950">
                {tc('statement.open_title')} ({formatDateIN(s.asOf)})
              </h2>
              {s.openLoans.length === 0 ? (
                <p className="mt-2 text-sm text-zinc-500">{tc('statement.open_none')}</p>
              ) : (
                <ul className="mt-2 divide-y divide-zinc-100 text-sm">
                  {s.openLoans.map((l) => (
                    <li key={l.loanId} className="py-2">
                      <div className="flex justify-between">
                        <span>
                          {tc('statement.col_receipt')} {l.invoiceNo}
                        </span>
                        <span className="font-medium tabular-nums">{inrPaise(l.payableToday)}</span>
                      </div>
                      <div className="text-xs text-zinc-500">
                        {tc('statement.due_date')} {formatDateIN(l.dueDate)} · {tc('statement.principal')} {inrPaise(l.principal)} ·{' '}
                        {tc('statement.interest_due')} {inrPaise(l.interestDue)}
                      </div>
                    </li>
                  ))}
                  <li className="flex justify-between py-2 font-semibold">
                    <span>{tc('statement.outstanding_total')}</span>
                    <span className="tabular-nums">{inrPaise(outstanding)}</span>
                  </li>
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </RequireCustomer>
  );
}

function SumRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-zinc-500">{k}</dt>
      <dd className="m-0 text-right font-semibold tabular-nums">{v}</dd>
    </div>
  );
}
