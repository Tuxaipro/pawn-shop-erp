import { todayInIndia } from '../../lib/todayIndia';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { loansApi } from '../../api/loans';
import { upiApi, type PaymentIntent, type StatementMatchResult, type UpiPurpose } from '../../api/upi';
import { PageHeader } from '../../components/PageHeader';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Input';
import { ConfirmBox, QrCard } from '../../components/upi/UpiQrCard';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { formatDateTimeIN } from '../../lib/formatDate';
import { cn } from '../../lib/cn';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const TABS = ['collect', 'pending', 'statement', 'confirmed', 'report'] as const;
type Tab = (typeof TABS)[number];

const statusVariant: Record<string, 'open' | 'closed' | 'renewed' | 'danger' | 'soon'> = {
  created: 'soon',
  submitted: 'renewed',
  confirmed: 'open',
  rejected: 'danger',
  expired: 'closed',
};

function Collect() {
  const { t } = useTranslation('upi');
  const { branchId } = useBranch();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const [receipt, setReceipt] = useState('');
  const [loanId, setLoanId] = useState<number | null>(params.get('loanId') ? Number(params.get('loanId')) : null);
  const [purpose, setPurpose] = useState<UpiPurpose>('interest');
  const [amount, setAmount] = useState('');
  const [intent, setIntent] = useState<PaymentIntent | null>(null);
  const [error, setError] = useState('');

  const { data: settings } = useQuery({ queryKey: ['upi', 'settings', branchId], queryFn: () => upiApi.settings(branchId) });
  const { data: due } = useQuery({
    queryKey: ['upi', 'due', loanId, branchId],
    queryFn: () => upiApi.due(loanId!, branchId),
    enabled: loanId != null,
    retry: false,
  });
  const { data: loan } = useQuery({
    queryKey: ['loans', 'detail', loanId, branchId],
    queryFn: () => loansApi.get(loanId!, branchId),
    enabled: loanId != null,
  });

  const find = useMutation({
    mutationFn: () => loansApi.list(branchId, { invoiceNo: receipt.trim(), settlementStatus: 0, page: 1, limit: 1 }),
    onSuccess: (r) => {
      if (r.items[0]) {
        setLoanId(r.items[0].id);
        setIntent(null);
      } else setError(t('loan_not_found'));
    },
    onError: (e: Error) => setError(e.message),
  });
  const create = useMutation({
    mutationFn: () => upiApi.create(branchId, { loanId: loanId!, purpose, amount: purpose === 'part_payment' ? Number(amount) : undefined }),
    onSuccess: (i) => setIntent(i),
    onError: (e: Error) => setError(e.message),
  });

  if (settings && (!settings.upiEnabled || !settings.upiVpa)) {
    return (
      <Alert>
        {t('not_set_up')} <Link to="/settings/upi">{t('set_up_link')}</Link>
      </Alert>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            find.mutate();
          }}
        >
          <Field label={t('receipt_no')} className="w-48">
            <Input value={receipt} onChange={(e) => setReceipt(e.target.value)} inputMode="numeric" data-testid="upi-receipt" />
          </Field>
          <Button type="submit" variant="secondary" disabled={!receipt.trim()}>
            {t('find')}
          </Button>
        </form>
        {loan && due && (
          <div className="mt-4 space-y-3">
            <div className="text-sm text-zinc-700">
              <span className="font-medium text-zinc-950">
                {t('receipt')} {loan.invoiceNo} · {loan.customer.name}
              </span>{' '}
              · {t('loan_amount')} {inr(loan.loanAmount)}
            </div>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('what_paying')}>
              {(['interest', 'part_payment', 'closure'] as UpiPurpose[]).map((p) => (
                <label
                  key={p}
                  className={cn(
                    'cursor-pointer rounded-lg p-3 text-sm ring-1',
                    purpose === p ? 'bg-zinc-950 text-white ring-zinc-950' : 'bg-white text-zinc-700 ring-zinc-950/10 hover:bg-zinc-50'
                  )}
                >
                  <input type="radio" className="sr-only" name="purpose" checked={purpose === p} onChange={() => setPurpose(p)} />
                  <div className="font-medium">{t(`purpose.${p}`)}</div>
                  <div className={cn('text-xs', purpose === p ? 'text-zinc-300' : 'text-zinc-500')}>
                    {p === 'interest' ? inr(due.interest) : p === 'closure' ? inr(due.closure) : t('any_amount')}
                  </div>
                </label>
              ))}
            </div>
            {purpose === 'part_payment' && (
              <Field label={t('amount')} className="w-48">
                <Input type="number" min={1} max={due.closure - 1} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
            )}
            <Button
              onClick={() => {
                setError('');
                create.mutate();
              }}
              disabled={create.isPending || (purpose === 'part_payment' && !(Number(amount) > 0)) || (purpose === 'interest' && due.interest <= 0)}
              data-testid="upi-show-qr"
            >
              {t('show_qr')}
            </Button>
          </div>
        )}
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </Card>
      {intent && (
        <QrCard
          intent={intent}
          onDone={() => {
            setIntent(null);
            setLoanId(null);
            setReceipt('');
            queryClient.invalidateQueries({ queryKey: ['upi'] });
            queryClient.invalidateQueries({ queryKey: ['loans'] });
          }}
        />
      )}
    </div>
  );
}

function IntentTable({ status }: { status: 'pending' | 'confirmed' }) {
  const { t } = useTranslation('upi');
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['upi', 'list', status],
    queryFn: () => upiApi.list({ status }),
    refetchInterval: status === 'pending' ? 300_000 : false, // live updates refresh it
  });
  const done = () => {
    queryClient.invalidateQueries({ queryKey: ['upi'] });
    queryClient.invalidateQueries({ queryKey: ['loans'] });
  };
  return (
    <TableCard>
      <DataTable>
        <THead>
          <tr>
            <TH>{t('cols.payment')}</TH>
            <TH>{t('cols.customer')}</TH>
            <TH>{t('cols.amount')}</TH>
            <TH>{t('cols.status')}</TH>
            <TH>{status === 'pending' ? t('cols.confirm') : t('cols.utr')}</TH>
          </tr>
        </THead>
        <TBody>
          {isLoading && (
            <tr>
              <TD colSpan={5}>…</TD>
            </tr>
          )}
          {!isLoading && data?.items.length === 0 && (
            <tr>
              <TD colSpan={5} className="text-zinc-500">
                {t('empty')}
              </TD>
            </tr>
          )}
          {data?.items.map((i) => (
            <tr key={i.id}>
              <TD>
                <div className="font-medium text-zinc-950">
                  {t(`purpose.${i.purpose}`)} · {t('receipt')} {i.receiptNo}
                </div>
                <div className="text-xs text-zinc-500">
                  <span className="font-mono">{i.refCode}</span> · {i.source === 'portal' ? t('from_portal') : t('at_counter')} ·{' '}
                  {formatDateTimeIN(i.submittedAt ?? i.createdAt)}
                </div>
              </TD>
              <TD>
                <div>{i.customerName}</div>
                <div className="text-xs text-zinc-500">{i.customerMobile}</div>
              </TD>
              <TD className="tabular-nums">{inr(i.amount)}</TD>
              <TD>
                <Badge variant={statusVariant[i.status]}>{t(`status.${i.status}`)}</Badge>
                {i.customerUtr && <div className="mt-1 text-xs text-zinc-500">{t('customer_says', { utr: i.customerUtr })}</div>}
              </TD>
              <TD>
                {status === 'pending' ? (
                  <ConfirmBox intent={i} onDone={done} />
                ) : (
                  <span className="font-mono text-xs">{i.utr ?? i.rejectReason ?? '—'}</span>
                )}
              </TD>
            </tr>
          ))}
        </TBody>
      </DataTable>
    </TableCard>
  );
}

function Report() {
  const { t } = useTranslation('upi');
  const today = todayInIndia();
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const { data } = useQuery({ queryKey: ['upi', 'report', from, to], queryFn: () => upiApi.report(from, to) });
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('from')} className="w-44">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t('to')} className="w-44">
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <div className="pb-2 text-sm text-zinc-600">
            {t('total')}: <span className="font-semibold tabular-nums text-zinc-950">{inr(data?.total ?? 0)}</span>
          </div>
        </div>
        <p className="mt-2 text-xs text-zinc-500">{t('report_help')}</p>
      </Card>
      {data && data.unconfirmedOver24h.length > 0 && (
        <Alert>{t('stale', { count: data.unconfirmedOver24h.length })}</Alert>
      )}
      <TableCard>
        <DataTable>
          <THead>
            <tr>
              <TH>{t('cols.date')}</TH>
              <TH>{t('cols.branch')}</TH>
              <TH>{t('cols.count')}</TH>
              <TH>{t('cols.amount')}</TH>
            </tr>
          </THead>
          <TBody>
            {data?.days.length === 0 && (
              <tr>
                <TD colSpan={4} className="text-zinc-500">
                  {t('empty')}
                </TD>
              </tr>
            )}
            {data?.days.map((d) => (
              <tr key={`${d.date}-${d.branchId}`}>
                <TD>{d.date.split('-').reverse().join('-')}</TD>
                <TD>{d.branchName}</TD>
                <TD className="tabular-nums">{d.count}</TD>
                <TD className="tabular-nums">{inr(d.amount)}</TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
    </div>
  );
}

/**
 * Bank statement matching: upload the bank's export, review the suggested matches and
 * confirm the ticked ones. Sure matches (short code or customer's UTR) are ticked by default;
 * amount-only matches must be checked by staff.
 */
function Statement() {
  const { t } = useTranslation('upi');
  const { branchId } = useBranch();
  const qc = useQueryClient();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<StatementMatchResult | null>(null);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<Record<number, string>>({});

  const match = useMutation({
    mutationFn: () => upiApi.matchStatement(branchId, file!),
    onSuccess: (r) => {
      setResult(r);
      setOutcome({});
      setTicked(new Set(r.matches.filter((m) => m.sure && m.utr).map((m) => m.intentId)));
      setError('');
    },
    onError: (e: Error) => setError(e.message),
  });
  const confirm = useMutation({
    mutationFn: () =>
      upiApi.confirmMatches(
        result!.matches.filter((m) => ticked.has(m.intentId) && m.utr).map((m) => ({ intentId: m.intentId, utr: m.utr! }))
      ),
    onSuccess: (r) => {
      const next: Record<number, string> = {};
      for (const x of r.results) next[x.intentId] = x.ok ? 'ok' : x.error ?? 'error';
      setOutcome(next);
      setTicked(new Set());
      toast(t('statement.confirmed', { count: r.confirmed }), 'success');
      qc.invalidateQueries({ queryKey: ['upi'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const howLabel = (h: string) => t(`statement.how.${h}`);
  const selectable = (result?.matches ?? []).filter((m) => m.utr && !outcome[m.intentId]);

  return (
    <div className="space-y-4">
      <Card>
        <p className="text-sm text-zinc-600">{t('statement.intro')}</p>
        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (file) match.mutate();
          }}
        >
          <Field label={t('statement.file')} className="min-w-[260px] flex-1">
            <Input type="file" accept=".csv,.xlsx,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Button type="submit" disabled={!file || match.isPending}>
            {match.isPending ? t('statement.reading') : t('statement.match')}
          </Button>
        </form>
        <p className="mt-2 text-xs text-zinc-500">{t('statement.privacy')}</p>
      </Card>
      {error && <Alert>{error}</Alert>}
      {result && (
        <>
          <p className="text-sm text-zinc-600">
            {t('statement.summary', { credits: result.creditsRead, pending: result.pendingRequests, matched: result.matches.length })}
          </p>
          {result.matches.length > 0 ? (
            <TableCard>
              <DataTable>
                <THead>
                  <tr>
                    <TH className="w-10" />
                    <TH>{t('statement.col_request')}</TH>
                    <TH>{t('statement.col_credit')}</TH>
                    <TH>{t('statement.col_how')}</TH>
                    <TH>UTR</TH>
                    <TH />
                  </tr>
                </THead>
                <TBody>
                  {result.matches.map((m) => (
                    <tr key={m.intentId}>
                      <TD>
                        <input
                          type="checkbox"
                          aria-label={t('statement.tick', { receipt: m.receiptNo })}
                          disabled={!m.utr || !!outcome[m.intentId]}
                          checked={ticked.has(m.intentId)}
                          onChange={(e) => {
                            const n = new Set(ticked);
                            if (e.target.checked) n.add(m.intentId);
                            else n.delete(m.intentId);
                            setTicked(n);
                          }}
                        />
                      </TD>
                      <TD>
                        <div className="font-semibold text-ink">
                          #{m.receiptNo} · {inr(m.amount)}
                        </div>
                        <div className="text-xs text-zinc-500">
                          {m.customerName} · {t(`purpose.${m.purpose}`)} · {m.refCode}
                        </div>
                      </TD>
                      <TD>
                        <div className="tabular-nums">
                          {m.statement.date ?? '—'} · {inr(m.statement.credit)}
                        </div>
                        <div className="max-w-[340px] truncate text-xs text-zinc-500" title={m.statement.narration}>
                          {m.statement.narration}
                        </div>
                      </TD>
                      <TD>
                        <Badge variant={m.sure ? 'green' : 'amber'}>{howLabel(m.how)}</Badge>
                      </TD>
                      <TD className="font-mono text-xs">{m.utr ?? <span className="text-red-700">{t('statement.no_utr')}</span>}</TD>
                      <TD className="text-xs">
                        {outcome[m.intentId] === 'ok' ? (
                          <Badge variant="open">{t('statement.done')}</Badge>
                        ) : outcome[m.intentId] ? (
                          <span className="text-red-700">{outcome[m.intentId]}</span>
                        ) : null}
                      </TD>
                    </tr>
                  ))}
                </TBody>
              </DataTable>
            </TableCard>
          ) : (
            <Card>
              <p className="text-sm text-zinc-600">{t('statement.none')}</p>
            </Card>
          )}
          {selectable.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" disabled={ticked.size === 0 || confirm.isPending} onClick={() => confirm.mutate()}>
                {t('statement.confirm', { count: ticked.size })}
              </Button>
              <span className="text-xs text-zinc-500">{t('statement.check_amount_only')}</span>
            </div>
          )}
          {result.unmatched.length > 0 && (
            <details className="rounded-xl border border-line bg-white p-4 text-sm">
              <summary className="cursor-pointer font-semibold text-ink">
                {t('statement.unmatched', { count: result.unmatched.length })}
              </summary>
              <ul className="mt-2 space-y-1 text-xs text-zinc-600">
                {result.unmatched.map((r) => (
                  <li key={r.line}>
                    {r.date ?? '—'} · {inr(r.credit)} · {r.narration}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}

/** UPI QR payments: show a QR for the exact amount due, confirm against the bank, and the waiting queue. */
export function UpiPage() {
  const { t } = useTranslation('upi');
  const [params, setParams] = useSearchParams();
  const tab = (TABS.includes(params.get('tab') as Tab) ? params.get('tab') : params.get('loanId') ? 'collect' : 'pending') as Tab;
  const { data: count } = useQuery({ queryKey: ['upi', 'count'], queryFn: upiApi.count });
  useEffect(() => {
    if (!params.get('tab') && count?.submitted === 0 && !params.get('loanId')) setParams({ tab: 'collect' }, { replace: true });
  }, [count, params, setParams]);
  return (
    <div className="space-y-4">
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      <div className="flex flex-wrap gap-2">
        {TABS.map((x) => (
          <button
            key={x}
            type="button"
            onClick={() => setParams({ tab: x })}
            className={cn(
              'inline-flex min-h-10 items-center rounded-full px-3.5 text-sm font-semibold font-medium transition',
              tab === x ? 'bg-zinc-950 text-white' : 'border border-line-2 bg-white text-ink hover:border-navy'
            )}
          >
            {t(`tabs.${x}`)}
            {x === 'pending' && !!count?.submitted && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-xs text-white">{count.submitted}</span>}
          </button>
        ))}
      </div>
      {tab === 'collect' && <Collect />}
      {tab === 'pending' && <IntentTable status="pending" />}
      {tab === 'statement' && <Statement />}
      {tab === 'confirmed' && <IntentTable status="confirmed" />}
      {tab === 'report' && <Report />}
    </div>
  );
}
