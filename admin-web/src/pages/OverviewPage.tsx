import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, date, inr } from '../lib/api';
import { PageTitle, Stat } from '../components/Shell';
import { Card, CardTitle } from '../components/ui/Card';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../components/ui/Table';

interface Overview {
  activeClients: number;
  readOnly: number;
  newThisMonth: number;
  mrr: number;
  debitsNext7Days: { amount: number; count: number };
  failedDebits: { receiptId: number; clientId: number; shop: string; amount: number; reason: string | null; nextRetryOn: string | null; mandateStatus: string }[];
  newLeads: { id: number; name: string; shop: string; state: string | null; branches: number; bestTime: string | null; mobile: string }[];
  migrations: Record<string, number>;
  signups: { signedUp: number; paid: number; pendingPayment: number; yearly: number };
}

export function OverviewPage() {
  const { data } = useQuery({ queryKey: ['overview'], queryFn: () => api.get<Overview>('/admin/overview') });
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  if (!data) return <p className="text-sm text-zinc-500">…</p>;
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Overview" subtitle={today} />
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Active clients" value={data.activeClients} hint={`+${data.newThisMonth} this month · ${data.readOnly} read-only`} />
        <Stat label="Monthly recurring revenue" value={inr(data.mrr)} hint="Yearly plans counted per month" />
        <Stat label="Debits next 7 days" value={inr(data.debitsNext7Days.amount)} hint={`${data.debitsNext7Days.count} clients`} />
        <Stat label="Failed debits" tone={data.failedDebits.length ? 'alert' : undefined} value={data.failedDebits.length} hint={data.failedDebits.some((f) => f.mandateStatus === 'revoked') ? 'Some mandates revoked' : 'Retrying'} />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-5">
          <TableCard>
            <div className="flex items-center justify-between gap-3 px-5 pt-[18px] pb-2">
              <div className="flex items-center gap-2.5">
                <CardTitle>Demo requests</CardTitle>
                {data.newLeads.length > 0 && <span className="rounded-full bg-[#FBF3DF] px-2.5 py-0.5 text-xs font-bold text-[#6B4800]">{data.newLeads.length} new</span>}
              </div>
              <Link to="/crm" className="inline-flex min-h-10 items-center rounded-[10px] border border-navy px-4 text-sm font-semibold text-ink no-underline hover:no-underline">
                Open CRM
              </Link>
            </div>
            <DataTable>
              <THead>
                <tr>
                  <TH>Name</TH>
                  <TH>Shop</TH>
                  <TH>State</TH>
                  <TH>Branches</TH>
                  <TH>Best time</TH>
                  <TH />
                </tr>
              </THead>
              <TBody>
                {data.newLeads.length === 0 && (
                  <tr>
                    <TD colSpan={6} className="text-zinc-500">No new requests.</TD>
                  </tr>
                )}
                {data.newLeads.map((l) => (
                  <tr key={l.id}>
                    <TD>{l.name}</TD>
                    <TD>{l.shop}</TD>
                    <TD>{l.state ?? '—'}</TD>
                    <TD>{l.branches}</TD>
                    <TD>{l.bestTime ?? '—'}</TD>
                    <TD className="text-right">
                      <a href={`tel:+91${l.mobile}`} className="inline-flex min-h-9 items-center rounded-[10px] border border-navy px-3.5 text-sm font-semibold text-ink no-underline hover:no-underline">
                        Call
                      </a>
                    </TD>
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
                  <TH>Next step</TH>
                </tr>
              </THead>
              <TBody>
                {data.failedDebits.length === 0 && (
                  <tr>
                    <TD colSpan={4} className="text-zinc-500">None.</TD>
                  </tr>
                )}
                {data.failedDebits.map((f) => (
                  <tr key={f.receiptId}>
                    <TD>
                      <Link to={`/clients/${f.clientId}`} className="font-semibold text-gold-ink underline">{f.shop}</Link>
                    </TD>
                    <TD className="tabular-nums">{inr(f.amount)}</TD>
                    <TD>{f.reason ?? '—'}</TD>
                    <TD>{f.mandateStatus === 'revoked' ? 'Re-approval link sent' : f.nextRetryOn ? `Retry ${date(f.nextRetryOn)}` : 'Grace period'}</TD>
                  </tr>
                ))}
              </TBody>
            </DataTable>
          </TableCard>
        </div>
        <div className="flex flex-col gap-5">
          <Card>
            <CardTitle>Migrations</CardTitle>
            <div className="mt-2 text-sm">
              {[
                ['waiting_data', 'Waiting for data'],
                ['trial_import', 'Trial import'],
                ['owner_signoff', 'Owner sign-off'],
                ['completed', 'Completed this month'],
              ].map(([k, l]) => (
                <div key={k} className="flex justify-between py-1">
                  <span className="text-ink-2">{l}</span>
                  <span className="font-bold tabular-nums">{data.migrations[k] ?? 0}</span>
                </div>
              ))}
            </div>
            <Link to="/migrations" className="mt-3 flex min-h-10 items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink no-underline hover:no-underline">
              Open migrations
            </Link>
          </Card>
          <Card>
            <CardTitle>Signups this month</CardTitle>
            <div className="mt-2 text-sm">
              {[
                ['Signed up', data.signups.signedUp],
                ['Paid', data.signups.paid],
                ['Pending payment', data.signups.pendingPayment],
                ['Chose yearly', `${data.signups.yearly} of ${data.signups.paid}`],
              ].map(([l, v]) => (
                <div key={String(l)} className="flex justify-between py-1">
                  <span className="text-ink-2">{l}</span>
                  <span className="font-bold tabular-nums">{v}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
