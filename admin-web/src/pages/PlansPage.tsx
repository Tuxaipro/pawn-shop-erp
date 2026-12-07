import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, inr } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { PageTitle } from '../components/Shell';
import { Button } from '../components/ui/Button';
import { Card, CardTitle } from '../components/ui/Card';
import { Field, Input } from '../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../components/ui/Table';

interface Plan {
  id: number;
  code: string;
  version: number;
  name: string;
  basePrice: number;
  includedBranches: number;
  extraBranchPrice: number;
  maxBranches: number | null;
  maxStaff: number | null;
  yearlyMonths: number;
  yearlyPrice: number | null;
  trialDays: number;
  setupFee: number;
  features: string[];
  clients: number;
  yearly: number;
}

const num = (v: string) => (v === '' ? null : Number(v));

function PlanCard({ plan, onChange }: { plan: Plan; onChange: (p: Plan) => void }) {
  const set = (k: keyof Plan, v: unknown) => onChange({ ...plan, [k]: v });
  return (
    <Card>
      <div className="flex items-baseline justify-between">
        <CardTitle>
          {plan.name} <span className="text-xs font-normal text-zinc-500">v{plan.version}</span>
        </CardTitle>
        <span className="text-xs text-zinc-500">{plan.clients} client(s)</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Field label="Base price / month">
          <Input type="number" value={plan.basePrice} onChange={(e) => set('basePrice', Number(e.target.value))} />
        </Field>
        <Field label="Branches included">
          <Input type="number" min={1} value={plan.includedBranches} onChange={(e) => set('includedBranches', Number(e.target.value))} />
        </Field>
        <Field label="Extra branch / month">
          <Input type="number" value={plan.extraBranchPrice} onChange={(e) => set('extraBranchPrice', Number(e.target.value))} />
        </Field>
        <Field label="Max branches (blank = no limit)">
          <Input type="number" value={plan.maxBranches ?? ''} onChange={(e) => set('maxBranches', num(e.target.value))} />
        </Field>
        <Field label="Staff logins (blank = no limit)">
          <Input type="number" value={plan.maxStaff ?? ''} onChange={(e) => set('maxStaff', num(e.target.value))} />
        </Field>
        <Field label="Yearly = months charged">
          <Input type="number" min={1} max={12} value={plan.yearlyMonths} onChange={(e) => set('yearlyMonths', Number(e.target.value))} />
        </Field>
        <Field label="Flat yearly price (optional)">
          <Input type="number" value={plan.yearlyPrice ?? ''} onChange={(e) => set('yearlyPrice', num(e.target.value))} />
        </Field>
        <Field label="Free trial days">
          <Input type="number" min={0} value={plan.trialDays} onChange={(e) => set('trialDays', Number(e.target.value))} />
        </Field>
      </div>
      <p className="mt-3 text-xs text-zinc-500">
        Yearly for {plan.includedBranches} branch(es): {inr(plan.yearlyPrice ?? plan.basePrice * plan.yearlyMonths)}
      </p>
    </Card>
  );
}

export function PlansPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { data } = useQuery({ queryKey: ['plans'], queryFn: () => api.get<{ features: { key: string; label: string }[]; plans: Plan[] }>('/admin/plans') });
  const [draft, setDraft] = useState<Plan[]>([]);
  useEffect(() => {
    if (data) setDraft(data.plans);
  }, [data]);
  const save = useMutation({
    mutationFn: async () => {
      for (const p of draft) {
        const orig = data!.plans.find((x) => x.id === p.id)!;
        const { id: _i, code, version: _v, clients: _c, yearly: _y, ...rest } = p;
        const { id: _i2, code: _c2, version: _v2, clients: _c3, yearly: _y2, ...restOrig } = orig;
        if (JSON.stringify(rest) !== JSON.stringify(restOrig)) await api.post(`/admin/plans/${code}/versions`, { ...rest, setupFee: rest.setupFee ?? 0 });
      }
    },
    onSuccess: () => {
      toast('Saved as new version(s)', 'success');
      qc.invalidateQueries({ queryKey: ['plans'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  if (!data) return <p className="text-sm text-zinc-500">…</p>;
  const toggle = (code: string, f: string) =>
    setDraft((d) => d.map((p) => (p.code === code ? { ...p, features: p.features.includes(f) ? p.features.filter((x) => x !== f) : [...p.features, f] } : p)));
  return (
    <div className="flex flex-col gap-5">
      <PageTitle
        title="Plans & features"
        subtitle="Changes apply to new signups. Existing clients keep their price until you move them."
        actions={can('plans') && <Button onClick={() => save.mutate()} disabled={save.isPending}>Save as new version</Button>}
      />
      <div className="grid gap-5 lg:grid-cols-3">
        {draft.map((p) => (
          <PlanCard key={p.code} plan={p} onChange={(np) => setDraft((d) => d.map((x) => (x.code === p.code ? np : x)))} />
        ))}
      </div>
      <TableCard>
        <div className="px-5 pt-[18px] pb-2">
          <CardTitle>Features by plan</CardTitle>
        </div>
        <DataTable>
          <THead>
            <tr>
              <TH>Feature</TH>
              {draft.map((p) => (
                <TH key={p.code}>{p.name}</TH>
              ))}
            </tr>
          </THead>
          <TBody>
            {data.features.map((f) => (
              <tr key={f.key}>
                <TD>{f.label}</TD>
                {draft.map((p) => (
                  <TD key={p.code}>
                    <input type="checkbox" className="h-4 w-4" aria-label={`${f.label} in ${p.name}`} checked={p.features.includes(f.key)} onChange={() => toggle(p.code, f.key)} disabled={!can('plans')} />
                  </TD>
                ))}
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
      <Card>
        <CardTitle>Migration fee (one-time)</CardTitle>
        <p className="mt-1 text-sm text-zinc-600">Half price on yearly plans; free when moving from Cyberzio's earlier software.</p>
        <table className="mt-3 text-sm">
          <thead className="text-zinc-500">
            <tr>
              <th className="pr-8 text-left">Branches</th>
              <th className="pr-8 text-left">Monthly plan</th>
              <th className="text-left">Yearly plan</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {[
              ['1', 2999],
              ['2–3', 5999],
              ['4–6', 9999],
              ['7+', 14999],
            ].map(([b, f]) => (
              <tr key={b}>
                <td className="pr-8">{b}</td>
                <td className="pr-8">{inr(Number(f))}</td>
                <td>{inr(Math.floor(Number(f) / 2))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
