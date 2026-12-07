import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, date, dateTime, inr } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { PageTitle } from '../components/Shell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardTitle } from '../components/ui/Card';
import { Field, Input, Select, Textarea } from '../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../components/ui/Table';
import { Chips } from '../components/ui/Chips';

const STATUS: Record<string, [string, 'open' | 'closed' | 'renewed' | 'danger' | 'soon']> = {
  active: ['Active', 'open'],
  past_due: ['Payment failed', 'danger'],
  read_only: ['Read-only', 'danger'],
  pending_payment: ['Pending payment', 'renewed'],
  provisioning: ['Setting up', 'soon'],
  suspended: ['Suspended', 'closed'],
  cancelled: ['Cancelled', 'closed'],
};
const MANDATE: Record<string, string> = { none: '—', pending: 'Waiting', active: 'Active', revoked: 'Revoked', expired: 'Expired', paused: 'Paused', failed: 'Failed' };

export function StatusBadge({ s }: { s: string }) {
  const [l, v] = STATUS[s] ?? [s, 'soon'];
  return <Badge variant={v}>{l}</Badge>;
}

interface ClientRow {
  id: number;
  slug: string;
  shopName: string;
  ownerName: string;
  state: string;
  plan: string | null;
  branches: number;
  cycle: string;
  status: string;
  mandateStatus: string;
  nextChargeOn: string | null;
  nextCharge: number | null;
}

export function ClientsPage() {
  const [status, setStatus] = useState('');
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => setQ(params.get('q') ?? ''), [params]);
  const { data } = useQuery({
    queryKey: ['clients', status, q],
    queryFn: () => api.get<{ counts: Record<string, number>; items: ClientRow[] }>(`/admin/clients?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}) })}`),
  });
  const total = Object.values(data?.counts ?? {}).reduce((s, n) => s + n, 0);
  const tabs: [string, string][] = [
    ['', `All · ${total}`],
    ...(['active', 'pending_payment', 'past_due', 'read_only', 'suspended', 'cancelled'] as const).map((s) => [s, `${STATUS[s][0]} · ${data?.counts[s] ?? 0}`] as [string, string]),
  ];
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Clients" subtitle={`${total} shops`} />
      <div className="flex flex-wrap items-center gap-3">
        <Chips label="Status" value={status} onChange={setStatus} options={tabs} />
        <div className="ml-auto w-72">
          <Input placeholder="Search shop, owner, mobile or GSTIN" aria-label="Search clients" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <TableCard>
        <DataTable>
          <THead>
            <tr>
              <TH>Shop</TH>
              <TH>Owner</TH>
              <TH>State</TH>
              <TH>Plan</TH>
              <TH>Branches</TH>
              <TH>Billing</TH>
              <TH>AutoPay</TH>
              <TH>Next debit</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {data?.items.map((c) => (
              <tr key={c.id}>
                <TD>
                  <Link to={`/clients/${c.id}`} className="font-bold">
                    {c.shopName}
                  </Link>
                  <div className="text-xs text-zinc-500">{c.slug}</div>
                </TD>
                <TD>{c.ownerName}</TD>
                <TD>{c.state}</TD>
                <TD>{c.plan ?? '—'}</TD>
                <TD className="tabular-nums">{c.branches}</TD>
                <TD className="capitalize">{c.cycle}</TD>
                <TD>{MANDATE[c.mandateStatus] ?? c.mandateStatus}</TD>
                <TD className="tabular-nums">{c.nextChargeOn ? `${date(c.nextChargeOn)} · ${inr(c.nextCharge)}` : '—'}</TD>
                <TD>
                  <StatusBadge s={c.status} />
                </TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
    </div>
  );
}

interface Receipt {
  id: number;
  number: string;
  kind: string;
  description: string;
  amount: number;
  status: string;
  dueOn: string;
  paidAt: string | null;
  gateway: string | null;
  failureReason: string | null;
  nextRetryOn: string | null;
  attempts: number;
}

interface ClientDetail {
  id: number;
  slug: string;
  shopName: string;
  ownerName: string;
  mobile: string;
  email: string;
  state: string;
  status: string;
  createdAt: string;
  activatedAt: string | null;
  shopUrl: string;
  plan: { code: string; name: string; version: number; isCurrent: boolean } | null;
  branches: number;
  cycle: string;
  charge: { amount: number; lines: { label: string; amount: number }[] } | null;
  nextCharge: number | null;
  nextChargeOn: string | null;
  pendingAdjustment: number;
  creditBalance: number;
  gateway: string | null;
  mandateStatus: string;
  mandateMax: number | null;
  mandateExpiry: string | null;
  graceUntil: string | null;
  notes: string;
  gstin: string | null;
  erpTenantId: number | null;
  receipts: Receipt[];
  migrations: { id: number; source: string; fee: number; feePaid: boolean; stage: string; signedOffAt: string | null }[];
  usage: { branches: number; staff: number; openLoans: number; whatsapp: number; customers: number; takenOn: string }[];
}

export function ClientDetailPage() {
  const { id = '' } = useParams();
  const toast = useToast();
  const { can } = useAuth();
  const qc = useQueryClient();
  const { data: c } = useQuery({ queryKey: ['client', id], queryFn: () => api.get<ClientDetail>(`/admin/clients/${id}`) });
  const [notes, setNotes] = useState<string | null>(null);
  const [change, setChange] = useState({ planCode: '', branches: '', cycle: '' });
  const refresh = () => qc.invalidateQueries({ queryKey: ['client', id] });
  const act = useMutation({
    mutationFn: (v: { path: string; body?: unknown }) => api.post<{ url?: string; status?: string }>(`/admin/clients/${id}/${v.path}`, v.body ?? {}),
    onSuccess: (r) => {
      if (r?.url) window.open(r.url, '_blank', 'noopener');
      toast('Done', 'success');
      refresh();
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const receiptAct = useMutation({
    mutationFn: (v: { rid: number; path: string; body?: unknown }) => api.post(`/admin/receipts/${v.rid}/${v.path}`, v.body ?? {}),
    onSuccess: () => {
      toast('Done', 'success');
      refresh();
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const ask = (q: string) => {
    const r = window.prompt(q);
    return r && r.trim().length >= 3 ? r.trim() : null;
  };
  if (!c) return <p className="text-sm text-zinc-500">…</p>;
  const u = c.usage[0];
  return (
    <div className="flex flex-col gap-5">
      <PageTitle
        title={c.shopName}
        subtitle={`${c.slug} · ${c.state} · client since ${date(c.activatedAt ?? c.createdAt)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge s={c.status} />
            {can('billing') && (c.status === 'past_due' || c.status === 'read_only') && (
              <>
                <Button onClick={() => act.mutate({ path: 'charge-now' })}>Charge now</Button>
                <Button variant="secondary" onClick={() => act.mutate({ path: 'pay-link' })}>
                  Send pay link
                </Button>
              </>
            )}
            {can('clients.login_as') && c.erpTenantId && (
              <Button
                variant="secondary"
                onClick={() => {
                  const reason = ask('Reason for signing in as this shop (recorded in both audit logs)');
                  if (reason) act.mutate({ path: 'login-as', body: { reason } });
                }}
              >
                Login as client (logged)
              </Button>
            )}
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle>Subscription</CardTitle>
          <dl className="mt-3 grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Plan</dt>
            <dd>
              {c.plan ? `${c.plan.name} v${c.plan.version}` : '—'} · {c.cycle}
              {c.plan && !c.plan.isCurrent && (
                <button type="button" className="ml-2 text-xs text-amber-700 underline" onClick={() => act.mutate({ path: 'move-to-current-plan' })}>
                  move to current price
                </button>
              )}
            </dd>
            <dt className="text-zinc-500">Branches</dt>
            <dd>{c.branches}</dd>
            <dt className="text-zinc-500">{c.cycle === 'yearly' ? 'Yearly' : 'Monthly'} charge</dt>
            <dd className="tabular-nums">{inr(c.charge?.amount)}</dd>
            <dt className="text-zinc-500">Next debit</dt>
            <dd className="tabular-nums">
              {date(c.nextChargeOn)} · {inr(c.nextCharge)}
              {c.pendingAdjustment ? <span className="text-xs text-zinc-500"> (incl. {inr(c.pendingAdjustment)} change)</span> : null}
            </dd>
            <dt className="text-zinc-500">Gateway</dt>
            <dd className="capitalize">{c.gateway ?? '—'}</dd>
            <dt className="text-zinc-500">AutoPay mandate</dt>
            <dd>
              {MANDATE[c.mandateStatus]} {c.mandateMax ? `· max ${inr(c.mandateMax)}` : ''} {c.mandateExpiry ? `· till ${date(c.mandateExpiry)}` : ''}
            </dd>
            {c.graceUntil && (
              <>
                <dt className="text-zinc-500">Read-only after</dt>
                <dd>{date(c.graceUntil)}</dd>
              </>
            )}
          </dl>
          {can('clients.write') && (
            <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-zinc-100 pt-4">
              <Field label="Plan" className="w-36">
                <Select value={change.planCode} onChange={(e) => setChange({ ...change, planCode: e.target.value })}>
                  <option value="">(same)</option>
                  <option value="starter">Starter</option>
                  <option value="business">Business</option>
                  <option value="enterprise">Enterprise</option>
                </Select>
              </Field>
              <Field label="Branches" className="w-24">
                <Input type="number" min={1} value={change.branches} placeholder={String(c.branches)} onChange={(e) => setChange({ ...change, branches: e.target.value })} />
              </Field>
              <Field label="Cycle" className="w-32">
                <Select value={change.cycle} onChange={(e) => setChange({ ...change, cycle: e.target.value })}>
                  <option value="">(same)</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </Select>
              </Field>
              <Button
                variant="secondary"
                disabled={!change.planCode && !change.branches && !change.cycle}
                onClick={() =>
                  act.mutate({
                    path: 'change',
                    body: {
                      ...(change.planCode ? { planCode: change.planCode } : {}),
                      ...(change.branches ? { branches: Number(change.branches) } : {}),
                      ...(change.cycle ? { cycle: change.cycle } : {}),
                    },
                  })
                }
              >
                Change plan
              </Button>
              {can('billing') && c.mandateStatus !== 'active' && (
                <Button variant="secondary" onClick={() => act.mutate({ path: 'mandate-link' })}>
                  Send AutoPay link
                </Button>
              )}
            </div>
          )}
          {can('clients.write') && (
            <div className="mt-3 flex flex-wrap gap-2">
              {c.status === 'pending_payment' || c.status === 'provisioning' ? (
                c.status === 'provisioning' && <Button variant="secondary" onClick={() => act.mutate({ path: 'provision' })}>Retry setting up the shop</Button>
              ) : (
                <>
                  {c.status !== 'suspended' && (
                    <Button variant="danger" onClick={() => { const reason = ask('Reason for suspending'); if (reason) act.mutate({ path: 'status', body: { action: 'suspend', reason } }); }}>
                      Suspend
                    </Button>
                  )}
                  {c.status !== 'active' && (
                    <Button variant="secondary" onClick={() => { const reason = ask('Reason for reactivating'); if (reason) act.mutate({ path: 'status', body: { action: 'reactivate', reason } }); }}>
                      Reactivate
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </Card>
        <Card>
          <CardTitle>Contact</CardTitle>
          <dl className="mt-3 grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Owner</dt>
            <dd>{c.ownerName}</dd>
            <dt className="text-zinc-500">Mobile</dt>
            <dd>
              <a href={`tel:+91${c.mobile}`}>+91 {c.mobile}</a>
            </dd>
            <dt className="text-zinc-500">Email</dt>
            <dd>{c.email}</dd>
            <dt className="text-zinc-500">Shop address</dt>
            <dd className="truncate">
              <a href={c.shopUrl} target="_blank" rel="noreferrer">
                {c.shopUrl}
              </a>
            </dd>
          </dl>
          <div className="mt-4 border-t border-zinc-100 pt-4">
            <CardTitle>Usage</CardTitle>
            {u ? (
              <dl className="mt-2 grid grid-cols-2 gap-y-1 text-sm">
                <dt className="text-zinc-500">Branches</dt>
                <dd>
                  {u.branches} of {c.branches}
                </dd>
                <dt className="text-zinc-500">Staff logins</dt>
                <dd>{u.staff}</dd>
                <dt className="text-zinc-500">Open pledges</dt>
                <dd>{u.openLoans}</dd>
                <dt className="text-zinc-500">WhatsApp (month)</dt>
                <dd>{u.whatsapp}</dd>
              </dl>
            ) : (
              <p className="mt-2 text-sm text-zinc-500">No usage yet.</p>
            )}
            {c.erpTenantId && (
              <button type="button" className="mt-2 text-xs underline" onClick={() => act.mutate({ path: 'sync' })}>
                Refresh from the shop
              </button>
            )}
          </div>
          <div className="mt-4 border-t border-zinc-100 pt-4">
            <CardTitle>Notes</CardTitle>
            <Textarea className="mt-2" rows={3} value={notes ?? c.notes} onChange={(e) => setNotes(e.target.value)} />
            {notes != null && notes !== c.notes && (
              <Button
                className="mt-2"
                variant="secondary"
                onClick={async () => {
                  await api.put(`/admin/clients/${id}`, { notes });
                  setNotes(null);
                  refresh();
                }}
              >
                Save notes
              </Button>
            )}
          </div>
        </Card>
      </div>
      <TableCard>
        <div className="px-5 pt-[18px] pb-2">
          <CardTitle>Payments</CardTitle>
        </div>
        <DataTable>
          <THead>
            <tr>
              <TH>Date</TH>
              <TH>Description</TH>
              <TH>Amount</TH>
              <TH>Gateway</TH>
              <TH>Status</TH>
              <TH> </TH>
            </tr>
          </THead>
          <TBody>
            {c.receipts.map((r) => (
              <tr key={r.id}>
                <TD>{date(r.paidAt ?? r.dueOn)}</TD>
                <TD>
                  {r.description}
                  <div className="text-xs text-zinc-500">{r.number}</div>
                </TD>
                <TD className="tabular-nums">{inr(r.amount)}</TD>
                <TD className="capitalize">{r.gateway ?? '—'}</TD>
                <TD>
                  <Badge variant={r.status === 'paid' ? 'open' : r.status === 'failed' ? 'danger' : 'soon'}>{r.status.replace('_', ' ')}</Badge>
                  {r.failureReason && (
                    <div className="mt-1 text-xs text-zinc-500">
                      {r.failureReason}
                      {r.nextRetryOn ? ` · retry ${date(r.nextRetryOn)}` : ''}
                    </div>
                  )}
                </TD>
                <TD>
                  {can('billing') && r.status !== 'paid' && r.status !== 'cancelled' && r.status !== 'refunded' && (
                    <button
                      type="button"
                      className="text-xs underline"
                      onClick={() => {
                        const note = ask('Paid by bank transfer / cheque: reference');
                        if (note) receiptAct.mutate({ rid: r.id, path: 'manual-payment', body: { note } });
                      }}
                    >
                      Record manual payment
                    </button>
                  )}
                  {r.status === 'paid' && (
                    <button
                      type="button"
                      className="text-xs underline"
                      onClick={async () => {
                        const { url } = await api.get<{ url: string }>(`/admin/receipts/${r.id}/pdf-link`);
                        window.open(url, '_blank', 'noopener');
                      }}
                    >
                      PDF
                    </button>
                  )}
                </TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
      {c.migrations.length > 0 && (
        <Card>
          <CardTitle>Migration</CardTitle>
          {c.migrations.map((m) => (
            <p key={m.id} className="mt-2 text-sm">
              {m.source.replace('_', ' ')} · fee {inr(m.fee)} {m.feePaid ? '(paid)' : '(unpaid)'} · {m.stage.replace('_', ' ')}
              {m.signedOffAt ? ` · signed off ${dateTime(m.signedOffAt)}` : ''}
            </p>
          ))}
        </Card>
      )}
    </div>
  );
}
