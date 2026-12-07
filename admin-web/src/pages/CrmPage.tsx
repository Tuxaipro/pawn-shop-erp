import { FormEvent, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, dateTime, inr } from '../lib/api';
import { useToast } from '../lib/toast';
import { PageTitle, Stat } from '../components/Shell';
import { Button } from '../components/ui/Button';
import { Card, CardTitle } from '../components/ui/Card';
import { Field, Input, Select, Textarea } from '../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../components/ui/Table';
import { Chips } from '../components/ui/Chips';

const PERIOD_LABEL: Record<string, string> = { month: 'this month', last_month: 'last month', year: 'this year', all: 'all time' };

const STAGES = [
  ['new', 'New'],
  ['contacted', 'Contacted'],
  ['demo_scheduled', 'Demo scheduled'],
  ['demo_done', 'Demo done · follow up'],
  ['won', 'Won'],
  ['lost', 'Lost'],
] as const;
const SOURCES = ['website', 'whatsapp', 'phone', 'referral', 'other'];

interface Lead {
  id: number;
  name: string;
  shopName: string;
  mobile: string;
  email: string | null;
  state: string | null;
  branches: number;
  source: string;
  stage: string;
  owner: { id: number; name: string } | null;
  bestTime: string | null;
  nextAction: string | null;
  nextActionOn: string | null;
  demoAt: string | null;
  expectedPlan: string | null;
  message: string | null;
  monthlyValue: number;
  client: { id: number; status: string } | null;
}

interface LeadsResponse {
  items: Lead[];
  funnel: { requests: number; contacted: number; demoDone: number; signedUp: number; paid: number };
  bySource: { source: string; requests: number; demos: number; paid: number }[];
  pipelineValue: number;
  openLeads: number;
  followUps?: { id: number; name: string; shopName: string; mobile: string; nextAction: string | null; nextActionOn: string | null; lastContact: { kind: string; text: string; at: string } | null }[];
  lostReasons?: { reason: string; count: number }[];
}

const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  if (m < 24 * 60) return `${Math.round(m / 60)} hrs ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

function LeadDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['lead', id], queryFn: () => api.get<Lead & { activities: { id: number; kind: string; text: string; createdAt: string }[] }>(`/admin/leads/${id}`) });
  const { data: team } = useQuery({ queryKey: ['team'], queryFn: () => api.get<{ users: { id: number; name: string }[] }>('/admin/team') });
  const [note, setNote] = useState('');
  const [kind, setKind] = useState('call');
  const [lost, setLost] = useState('');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['lead', id] });
    qc.invalidateQueries({ queryKey: ['leads'] });
  };
  const update = useMutation({
    mutationFn: (b: Record<string, unknown>) => api.put(`/admin/leads/${id}`, b),
    onSuccess: refresh,
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const add = useMutation({
    mutationFn: () => api.post(`/admin/leads/${id}/activities`, { kind, text: note }),
    onSuccess: () => {
      setNote('');
      refresh();
    },
  });
  if (!data) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-navy/40" onClick={onClose}>
      <div className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={data.shopName}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-display text-xl font-bold">{data.shopName}</h2>
            <p className="text-sm text-zinc-600">
              {data.name} · {data.state ?? '—'} · {data.branches} branch(es) · {data.source}
            </p>
            <p className="mt-1 text-sm">
              <a href={`tel:+91${data.mobile}`}>+91 {data.mobile}</a> ·{' '}
              <a href={`https://wa.me/91${data.mobile}`} target="_blank" rel="noreferrer">
                WhatsApp
              </a>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-xl text-zinc-400">
            ×
          </button>
        </div>
        {data.message && <p className="mt-3 rounded-xl bg-page p-3 text-sm">{data.message}</p>}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Stage">
            <Select value={data.stage} onChange={(e) => (e.target.value === 'lost' ? setLost(' ') : update.mutate({ stage: e.target.value }))}>
              {STAGES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Owner">
            <Select value={data.owner?.id ?? ''} onChange={(e) => update.mutate({ ownerId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Unassigned</option>
              {team?.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Next action">
            <Input defaultValue={data.nextAction ?? ''} onBlur={(e) => e.target.value !== (data.nextAction ?? '') && update.mutate({ nextAction: e.target.value })} />
          </Field>
          <Field label="On">
            <Input type="date" defaultValue={data.nextActionOn ?? ''} onChange={(e) => update.mutate({ nextActionOn: e.target.value || null })} />
          </Field>
          <Field label="Demo at">
            <Input
              type="datetime-local"
              defaultValue={data.demoAt ? new Date(data.demoAt).toISOString().slice(0, 16) : ''}
              onChange={(e) => e.target.value && update.mutate({ demoAt: new Date(e.target.value).toISOString(), stage: 'demo_scheduled' })}
            />
          </Field>
          <Field label="Expected plan">
            <Select value={data.expectedPlan ?? ''} onChange={(e) => update.mutate({ expectedPlan: e.target.value })}>
              <option value="">—</option>
              <option value="starter">Starter</option>
              <option value="business">Business</option>
              <option value="enterprise">Enterprise</option>
            </Select>
          </Field>
        </div>
        {lost && (
          <form
            className="mt-3 flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              update.mutate({ stage: 'lost', lostReason: lost.trim() });
              setLost('');
            }}
          >
            <Field label="Why lost?" className="flex-1">
              <Input autoFocus value={lost.trim()} onChange={(e) => setLost(e.target.value || ' ')} />
            </Field>
            <Button type="submit" variant="danger" disabled={!lost.trim()}>
              Mark lost
            </Button>
          </form>
        )}
        {data.client && <p className="mt-3 text-sm text-emerald-700">Signed up · client #{data.client.id} ({data.client.status})</p>}
        <div className="mt-6">
          <CardTitle>Activity</CardTitle>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim()) add.mutate();
            }}
          >
            <div className="w-28">
              <Select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="call">Call</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="demo">Demo</option>
                <option value="note">Note</option>
              </Select>
            </div>
            <div className="flex-1">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened?" />
            </div>
            <Button type="submit" disabled={!note.trim()}>
              Add
            </Button>
          </form>
          <ul className="mt-3 space-y-2">
            {data.activities.map((a) => (
              <li key={a.id} className="text-sm">
                <span className="text-xs text-zinc-500">{dateTime(a.createdAt)} · {a.kind}</span>
                <div>{a.text}</div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function AddLead({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', shopName: '', mobile: '', state: 'Tamil Nadu', branches: '1', source: 'phone', message: '' });
  const save = useMutation({
    mutationFn: () => api.post('/admin/leads', { ...f, branches: Number(f.branches) }),
    onSuccess: () => {
      toast('Lead added', 'success');
      onDone();
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  return (
    <Card>
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Name" required>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        </Field>
        <Field label="Shop" required>
          <Input value={f.shopName} onChange={(e) => setF({ ...f, shopName: e.target.value })} required />
        </Field>
        <Field label="Mobile" required>
          <Input value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} required />
        </Field>
        <Field label="State">
          <Input value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })} />
        </Field>
        <Field label="Branches">
          <Input type="number" min={1} value={f.branches} onChange={(e) => setF({ ...f, branches: e.target.value })} />
        </Field>
        <Field label="Source">
          <Select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
            {SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>
        <Field label="Notes" className="sm:col-span-3">
          <Textarea value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} rows={2} />
        </Field>
        <div>
          <Button type="submit" disabled={save.isPending}>
            Save lead
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Demo requests from the website, WhatsApp and calls, through to paid. */
export function CrmPage() {
  const qc = useQueryClient();
  const [period, setPeriod] = useState('month');
  const [open, setOpen] = useState<number | null>(null);
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(params.get('add') === '1');
  useEffect(() => {
    if (params.get('add') === '1') {
      setAdding(true);
      params.delete('add');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);
  const { data } = useQuery({ queryKey: ['leads', period], queryFn: () => api.get<LeadsResponse>(`/admin/leads?period=${period}`) });
  const move = useMutation({
    mutationFn: (v: { id: number; stage: string }) => api.put(`/admin/leads/${v.id}`, { stage: v.stage }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['leads'] }),
  });
  return (
    <div className="flex flex-col gap-5">
      <PageTitle
        title="CRM & demos"
        subtitle="Demo requests from the website, WhatsApp and calls, through to paid"
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Chips
              label="Period"
              value={period}
              onChange={setPeriod}
              options={[
                ['month', 'This month'],
                ['last_month', 'Last month'],
                ['year', 'This year'],
                ['all', 'All'],
              ]}
            />
            <Button onClick={() => setAdding((v) => !v)}>+ Add lead</Button>
          </div>
        }
      />
      {adding && (
        <AddLead
          onDone={() => {
            setAdding(false);
            qc.invalidateQueries({ queryKey: ['leads'] });
          }}
        />
      )}
      {data && (
        <>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Demo requests" value={data.funnel.requests} />
            <Stat label="Demo to signup" value={pct(data.funnel.signedUp, data.funnel.demoDone)} hint={`${data.funnel.signedUp} of ${data.funnel.demoDone} demos`} />
            <Stat label="Request to paid" value={pct(data.funnel.paid, data.funnel.requests)} hint={`${data.funnel.paid} paid`} />
            <Stat label="Pipeline value" value={`${inr(data.pipelineValue)}/mo`} hint={`${data.openLeads} open leads · if all convert`} />
          </div>
          <div className="grid gap-5 lg:grid-cols-[2fr_3fr]">
            <Card>
              <CardTitle>Conversion funnel · {PERIOD_LABEL[period] ?? period}</CardTitle>
              <ol className="mt-3 flex flex-col gap-2.5">
                {(
                  [
                    ['Demo requests', data.funnel.requests],
                    ['Contacted', data.funnel.contacted],
                    ['Demo done', data.funnel.demoDone],
                    ['Signed up', data.funnel.signedUp],
                    ['Paid', data.funnel.paid],
                  ] as [string, number][]
                ).map(([l, v], i, arr) => (
                  <li key={l} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-sm">
                    <span className="font-semibold">{l}</span>
                    <span className="block h-7 rounded-md bg-row">
                      <span
                        className="flex h-7 min-w-8 items-center rounded-md bg-navy pl-2.5 text-[13px] font-bold text-white"
                        style={{ width: `${data.funnel.requests ? (v / data.funnel.requests) * 100 : 0}%` }}
                      >
                        {v}
                      </span>
                    </span>
                    <span className="w-36 whitespace-nowrap text-[13px] text-ink-2">{i > 0 ? `from previous: ${pct(v, arr[i - 1]![1])}` : ''}</span>
                  </li>
                ))}
              </ol>
            </Card>
            <TableCard>
              <div className="px-5 pt-[18px] pb-2">
                <CardTitle>By source</CardTitle>
              </div>
              <DataTable>
                <THead>
                  <tr>
                    <TH>Source</TH>
                    <TH>Requests</TH>
                    <TH>Demos</TH>
                    <TH>Paid</TH>
                    <TH>Conversion</TH>
                  </tr>
                </THead>
                <TBody>
                  {data.bySource.map((s) => (
                    <tr key={s.source}>
                      <TD className="capitalize">{s.source}</TD>
                      <TD className="tabular-nums">{s.requests}</TD>
                      <TD className="tabular-nums">{s.demos}</TD>
                      <TD className="tabular-nums">{s.paid}</TD>
                      <TD className="tabular-nums">{pct(s.paid, s.requests)}</TD>
                    </tr>
                  ))}
                </TBody>
              </DataTable>
            </TableCard>
          </div>
          <div className="grid items-start gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {STAGES.map(([stage, label]) => {
              const items = data.items.filter((l) => l.stage === stage);
              return (
                <section key={stage} className="flex min-w-0 flex-col gap-2.5 rounded-[14px] bg-row p-3" aria-label={label}>
                  <h2 className="m-0 flex items-center justify-between text-[15px] font-bold">
                    {label}
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs">{items.length}</span>
                  </h2>
                  <div className="flex flex-col gap-2">
                    {items.map((l) => (
                      <article key={l.id} className="flex flex-col gap-1 rounded-xl border border-line bg-white p-3 text-[13px]">
                        <button type="button" className="text-left text-sm font-bold hover:underline" onClick={() => setOpen(l.id)}>
                          {l.shopName}
                        </button>
                        <div className="text-ink-2">
                          {l.name} · {l.state ?? '—'} · {l.branches}
                        </div>
                        {l.nextAction && <div className="font-bold text-[#8F2D1F]">{l.nextAction}</div>}
                        <div className="flex items-center justify-between gap-2 text-ink-2">
                          <span>{l.owner?.name ?? 'Unassigned'}</span>
                          <span className="font-semibold tabular-nums text-ink">{inr(l.monthlyValue)}/mo</span>
                        </div>
                        {!['won', 'lost'].includes(stage) && (
                          <select
                            aria-label="Move to"
                            className="mt-1 min-h-8 w-full rounded-lg border border-line-2 bg-white px-2 text-xs"
                            value=""
                            onChange={(e) => (e.target.value === 'lost' ? setOpen(l.id) : e.target.value && move.mutate({ id: l.id, stage: e.target.value }))}
                          >
                            <option value="">Move to…</option>
                            {STAGES.filter(([s]) => s !== stage).map(([s, lb]) => (
                              <option key={s} value={s}>
                                {lb}
                              </option>
                            ))}
                          </select>
                        )}
                      </article>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <TableCard>
              <div className="px-5 pt-[18px] pb-2">
                <CardTitle>Follow-ups due today</CardTitle>
              </div>
              <DataTable>
                <THead>
                  <tr>
                    <TH>Lead</TH>
                    <TH>Shop</TH>
                    <TH>Last contact</TH>
                    <TH>Next step</TH>
                    <TH />
                  </tr>
                </THead>
                <TBody>
                  {(data.followUps ?? []).length === 0 && (
                    <tr>
                      <TD colSpan={5} className="text-zinc-500">Nothing due today.</TD>
                    </tr>
                  )}
                  {(data.followUps ?? []).map((f) => (
                    <tr key={f.id}>
                      <TD>
                        <button type="button" className="font-semibold hover:underline" onClick={() => setOpen(f.id)}>
                          {f.name}
                        </button>
                      </TD>
                      <TD>{f.shopName}</TD>
                      <TD>{f.lastContact ? `${f.lastContact.kind === 'note' ? 'Noted' : f.lastContact.kind} ${ago(f.lastContact.at)}` : '—'}</TD>
                      <TD>{f.nextAction ?? '—'}</TD>
                      <TD>
                        <div className="flex justify-end gap-2">
                          <a href={`tel:+91${f.mobile}`} className="inline-flex min-h-9 items-center rounded-[10px] border border-navy px-3.5 text-sm font-semibold text-ink no-underline hover:no-underline">
                            Call
                          </a>
                          <a href={`https://wa.me/91${f.mobile}`} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center rounded-[10px] border border-navy px-3.5 text-sm font-semibold text-ink no-underline hover:no-underline">
                            WhatsApp
                          </a>
                        </div>
                      </TD>
                    </tr>
                  ))}
                </TBody>
              </DataTable>
            </TableCard>
            <Card>
              <CardTitle>Why we lost (this month)</CardTitle>
              <div className="mt-2 text-sm">
                {(data.lostReasons ?? []).length === 0 && <p className="m-0 text-ink-2">No lost leads this month.</p>}
                {(data.lostReasons ?? []).map((r) => (
                  <div key={r.reason} className="flex justify-between gap-3 py-1">
                    <span className="text-ink-2">{r.reason}</span>
                    <span className="font-bold tabular-nums">{r.count}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
      {open != null && <LeadDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
