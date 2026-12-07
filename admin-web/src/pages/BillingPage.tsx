import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, date, dateTime, inr } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { PageTitle } from '../components/Shell';
import { Alert } from '../components/ui/Alert';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardTitle } from '../components/ui/Card';
import { Field, Input, Select } from '../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../components/ui/Table';

interface Gw {
  gateway: string;
  enabled: boolean;
  isDefault: boolean;
  environment: string;
  keyId: string | null;
  hasSecret: boolean;
  hasWebhookSecret: boolean;
  lastWebhookAt: string | null;
  activeMandates: number;
  webhookUrl: string;
}
interface R {
  id: number;
  number: string;
  clientId: number;
  shop: string;
  amount: number;
  status: string;
  dueOn: string;
  noticeSentAt: string | null;
  gateway: string | null;
  method: string | null;
  attempts: number;
  nextRetryOn: string | null;
  reason: string | null;
  mandateStatus: string;
  paidAt: string | null;
  kind: string;
}

function GatewayCard({ g, onSaved }: { g: Gw; onSaved: () => void }) {
  const toast = useToast();
  const { can } = useAuth();
  const [keys, setKeys] = useState({ keyId: '', keySecret: '', webhookSecret: '', environment: g.environment });
  const save = useMutation({
    mutationFn: (b: Record<string, unknown>) => api.put(`/admin/gateways/${g.gateway}`, b),
    onSuccess: () => {
      toast('Saved', 'success');
      setKeys({ keyId: '', keySecret: '', webhookSecret: '', environment: keys.environment });
      onSaved();
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const name = g.gateway === 'razorpay' ? 'Razorpay' : 'Cashfree';
  return (
    <Card>
      <div className="flex items-center justify-between">
        <CardTitle>{name}</CardTitle>
        <Badge variant={g.enabled ? 'open' : 'closed'}>{g.enabled ? 'On' : 'Off'}</Badge>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
        <dt className="text-zinc-500">Take new AutoPay mandates</dt>
        <dd>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4" checked={g.enabled} disabled={!can('gateways')} onChange={(e) => save.mutate({ enabled: e.target.checked })} />
            {g.enabled ? 'Yes' : 'No'}
          </label>
        </dd>
        <dt className="text-zinc-500">Default for new signups</dt>
        <dd>
          <label className="flex items-center gap-2">
            <input type="radio" name="default-gw" className="h-4 w-4" checked={g.isDefault} disabled={!can('gateways')} onChange={() => save.mutate({ isDefault: true })} />
            {g.isDefault ? 'Yes' : 'No'}
          </label>
        </dd>
        <dt className="text-zinc-500">Key</dt>
        <dd className="font-mono text-xs">{g.keyId ?? 'not entered'}</dd>
        <dt className="text-zinc-500">Webhook</dt>
        <dd>{g.lastWebhookAt ? `last event ${dateTime(g.lastWebhookAt)}` : g.hasWebhookSecret ? 'secret saved, no events yet' : 'not set up'}</dd>
        <dt className="text-zinc-500">Active mandates</dt>
        <dd>{g.activeMandates}</dd>
      </dl>
      <p className="mt-2 break-all text-xs text-zinc-500">Webhook URL: {g.webhookUrl}</p>
      {can('gateways') && (
        <form
          className="mt-4 grid grid-cols-2 gap-2 border-t border-zinc-100 pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(Object.fromEntries(Object.entries(keys).filter(([, v]) => v)));
          }}
        >
          <Field label={g.gateway === 'razorpay' ? 'Key id' : 'Client id'}>
            <Input value={keys.keyId} onChange={(e) => setKeys({ ...keys, keyId: e.target.value })} autoComplete="off" />
          </Field>
          <Field label={g.gateway === 'razorpay' ? 'Key secret' : 'Client secret'}>
            <Input type="password" value={keys.keySecret} onChange={(e) => setKeys({ ...keys, keySecret: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Webhook secret">
            <Input type="password" value={keys.webhookSecret} onChange={(e) => setKeys({ ...keys, webhookSecret: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Mode">
            <Select value={keys.environment} onChange={(e) => setKeys({ ...keys, environment: e.target.value })}>
              <option value="test">Test</option>
              <option value="live">Live</option>
            </Select>
          </Field>
          <div className="col-span-2">
            <Button type="submit" variant="secondary" disabled={save.isPending}>
              Save keys
            </Button>
            <span className="ml-2 text-xs text-zinc-500">Stored encrypted. Leave blank to keep.</span>
          </div>
        </form>
      )}
    </Card>
  );
}

export function BillingPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data } = useQuery({
    queryKey: ['billing'],
    queryFn: () => api.get<{ gateways: Gw[]; mock: boolean; perDebitLimit: number; upcoming: R[]; failed: R[]; recent: R[] }>('/admin/billing'),
  });
  const retry = useMutation({
    mutationFn: (id: number) => api.post<{ status: string }>(`/admin/receipts/${id}/retry`),
    onSuccess: (r) => {
      toast(`Retry: ${r.status}`, r.status === 'failed' ? 'error' : 'success');
      qc.invalidateQueries({ queryKey: ['billing'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const link = useMutation({
    mutationFn: (clientId: number) => api.post(`/admin/clients/${clientId}/mandate-link`),
    onSuccess: () => toast('Re-approval link sent', 'success'),
    onError: (e: Error) => toast(e.message, 'error'),
  });
  if (!data) return <p className="text-sm text-zinc-500">…</p>;
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Billing & gateways" subtitle="UPI AutoPay mandates. Our server decides when and how much to debit." />
      {data.mock && <Alert variant="info">Test gateway is on (GATEWAY_MOCK=1): payments are simulated. Never in production.</Alert>}
      <div className="grid gap-5 lg:grid-cols-2">
        {data.gateways.map((g) => (
          <GatewayCard key={g.gateway} g={g} onSaved={() => qc.invalidateQueries({ queryKey: ['billing'] })} />
        ))}
      </div>
      <p className="text-xs text-zinc-500">AutoPay debits up to {inr(data.perDebitLimit)} run without the owner's PIN. Larger renewals are sent as a payment link.</p>
      <TableCard>
        <div className="px-5 pt-[18px] pb-2">
          <CardTitle>Upcoming debits · next 7 days</CardTitle>
        </div>
        <DataTable>
          <THead>
            <tr>
              <TH>Client</TH>
              <TH>Amount</TH>
              <TH>Pre-debit notice</TH>
              <TH>Debit date</TH>
              <TH>Gateway</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {data.upcoming.length === 0 && (
              <tr>
                <TD colSpan={6} className="text-zinc-500">None.</TD>
              </tr>
            )}
            {data.upcoming.map((r) => (
              <tr key={r.id}>
                <TD>
                  <Link to={`/clients/${r.clientId}`}>{r.shop}</Link>
                </TD>
                <TD className="tabular-nums">{inr(r.amount)}</TD>
                <TD>{r.noticeSentAt ? `Sent ${date(r.noticeSentAt)}` : 'Notice pending'}</TD>
                <TD>{date(r.dueOn)}</TD>
                <TD className="capitalize">{r.gateway ?? '—'}</TD>
                <TD>{r.method === 'link' ? 'Payment link' : r.status === 'charging' ? 'Processing' : 'Scheduled'}</TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
      <TableCard>
        <div className="px-5 pt-[18px] pb-2">
          <CardTitle>Failed debits</CardTitle>
        </div>
        <DataTable>
          <THead>
            <tr>
              <TH>Client</TH>
              <TH>Amount</TH>
              <TH>Reason</TH>
              <TH>Retries</TH>
              <TH>Action</TH>
            </tr>
          </THead>
          <TBody>
            {data.failed.length === 0 && (
              <tr>
                <TD colSpan={5} className="text-zinc-500">None.</TD>
              </tr>
            )}
            {data.failed.map((r) => (
              <tr key={r.id}>
                <TD>
                  <Link to={`/clients/${r.clientId}`}>{r.shop}</Link>
                </TD>
                <TD className="tabular-nums">{inr(r.amount)}</TD>
                <TD>{r.reason ?? '—'}</TD>
                <TD>
                  {Math.min(r.attempts, 4) - 1} of 3{r.nextRetryOn ? ` · next ${date(r.nextRetryOn)}` : ' · stopped'}
                </TD>
                <TD>
                  {r.mandateStatus === 'revoked' ? (
                    <Button variant="secondary" onClick={() => link.mutate(r.clientId)}>
                      Send re-approval link
                    </Button>
                  ) : (
                    <Button variant="secondary" onClick={() => retry.mutate(r.id)} disabled={retry.isPending}>
                      Retry now
                    </Button>
                  )}
                </TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
      <TableCard>
        <div className="px-5 pt-[18px] pb-2">
          <CardTitle>Recent payments</CardTitle>
        </div>
        <DataTable>
          <THead>
            <tr>
              <TH>Paid</TH>
              <TH>Receipt</TH>
              <TH>Client</TH>
              <TH>Amount</TH>
              <TH>Method</TH>
            </tr>
          </THead>
          <TBody>
            {data.recent.map((r) => (
              <tr key={r.id}>
                <TD>{dateTime(r.paidAt)}</TD>
                <TD className="font-mono text-xs">{r.number}</TD>
                <TD>
                  <Link to={`/clients/${r.clientId}`}>{r.shop}</Link>
                </TD>
                <TD className="tabular-nums">{inr(r.amount)}</TD>
                <TD className="capitalize">{r.method ?? '—'} · {r.gateway ?? ''}</TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
    </div>
  );
}
