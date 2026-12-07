import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, date, inr } from '../lib/api';
import { useToast } from '../lib/toast';
import { PageTitle, Stat } from '../components/Shell';
import { Select } from '../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../components/ui/Table';

const STAGES = [
  ['waiting_payment', 'Waiting for payment'],
  ['waiting_data', 'Waiting for data'],
  ['trial_import', 'Trial import'],
  ['owner_signoff', 'Owner sign-off'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
];

interface M {
  id: number;
  source: string;
  fee: number;
  feePaid: boolean;
  stage: string;
  ownerId: number | null;
  ownerName: string | null;
  dueOn: string | null;
  reconciliation: string | null;
  trialRuns: number;
  client: { id: number; shopName: string; cycle: string };
}

export function MigrationsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data } = useQuery({ queryKey: ['migrations'], queryFn: () => api.get<M[]>('/admin/migrations') });
  const { data: team } = useQuery({ queryKey: ['team'], queryFn: () => api.get<{ users: { id: number; name: string }[] }>('/admin/team') });
  const upd = useMutation({
    mutationFn: (v: { id: number; body: Record<string, unknown> }) => api.put(`/admin/migrations/${v.id}`, v.body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['migrations'] }),
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const n = (s: string) => data?.filter((m) => m.stage === s).length ?? 0;
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Migrations" subtitle="From paid to signed off. The shop runs trial imports in Settings → Data import; record the totals here." />
      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Waiting for data" value={n('waiting_data')} />
        <Stat label="Trial import" value={n('trial_import')} />
        <Stat label="Owner sign-off" value={n('owner_signoff')} />
        <Stat label="Completed" value={n('completed')} />
      </div>
      <TableCard>
        <DataTable>
          <THead>
            <tr>
              <TH>Shop</TH>
              <TH>Fee</TH>
              <TH>Source</TH>
              <TH>Stage</TH>
              <TH>Reconciliation</TH>
              <TH>Owner</TH>
              <TH>Due</TH>
            </tr>
          </THead>
          <TBody>
            {data?.map((m) => (
              <tr key={m.id}>
                <TD>
                  <Link to={`/clients/${m.client.id}`}>{m.client.shopName}</Link>
                  <div className="text-xs capitalize text-zinc-500">{m.client.cycle}</div>
                </TD>
                <TD className="tabular-nums">
                  {inr(m.fee)} · {m.feePaid ? 'paid' : 'pending'}
                </TD>
                <TD className="capitalize">{m.source.replace(/_/g, ' ')}</TD>
                <TD>
                  <Select aria-label="Stage" value={m.stage} onChange={(e) => upd.mutate({ id: m.id, body: { stage: e.target.value, ...(e.target.value === 'trial_import' ? { trialRun: true } : {}) } })}>
                    {STAGES.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </Select>
                  <div className="mt-1 text-xs text-zinc-500">{m.trialRuns} trial run(s)</div>
                </TD>
                <TD>
                  <input
                    className="w-56 rounded border border-zinc-200 px-2 py-1 text-sm"
                    aria-label="Reconciliation"
                    defaultValue={m.reconciliation ?? ''}
                    placeholder="e.g. loans ✓ · weight differs 0.4 g"
                    onBlur={(e) => e.target.value !== (m.reconciliation ?? '') && upd.mutate({ id: m.id, body: { reconciliation: e.target.value } })}
                  />
                </TD>
                <TD>
                  <Select aria-label="Owner" value={m.ownerId ?? ''} onChange={(e) => upd.mutate({ id: m.id, body: { ownerId: e.target.value ? Number(e.target.value) : null } })}>
                    <option value="">—</option>
                    {team?.users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </Select>
                </TD>
                <TD>
                  <input
                    type="date"
                    aria-label="Due"
                    className="rounded border border-zinc-200 px-2 py-1 text-sm"
                    defaultValue={m.dueOn ?? ''}
                    onChange={(e) => upd.mutate({ id: m.id, body: { dueOn: e.target.value || null } })}
                  />
                  {m.dueOn && <div className="text-xs text-zinc-500">{date(m.dueOn)}</div>}
                </TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
    </div>
  );
}
