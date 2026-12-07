import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, dateTime } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { PageTitle } from '../components/Shell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardTitle } from '../components/ui/Card';
import { Field, Input, Select } from '../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../components/ui/Table';
import { digits, generateMpin, mpinProblem } from '../lib/mpin';

const CAN: Record<string, string> = {
  owner: 'Everything',
  sales: 'CRM, clients (view)',
  support: 'Clients, migrations, login-as with reason',
  finance: 'Billing, gateways, refunds',
};

interface Team {
  users: { id: number; name: string; mobile: string | null; role: string; totpEnabled: boolean; isActive: boolean; lastActiveAt: string | null; canSignIn: boolean }[];
  audit: { id: number; at: string; who: string; action: string; entity: string; entityId: string | null; details: Record<string, unknown> | null }[];
}

export function TeamPage() {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['team'], queryFn: () => api.get<Team>('/admin/team') });
  const [inv, setInv] = useState({ name: '', mobile: '', role: 'sales', mpin: '' });
  const [show, setShow] = useState(false);
  /** The MPIN is shown once, right after it is set; only its hash is stored. */
  const [shown, setShown] = useState<{ name: string; mobile: string; mpin: string } | null>(null);
  const [reset, setReset] = useState<{ id: number; name: string; mobile: string; mpin: string } | null>(null);
  const invIssue = inv.mpin.length === 6 ? mpinProblem(inv.mpin) : null;
  const resetIssue = reset && reset.mpin.length === 6 ? mpinProblem(reset.mpin) : null;
  const invite = useMutation({
    mutationFn: () => api.post<{ id: number; mobile: string; mpin: string }>('/admin/team', inv),
    onSuccess: (r) => {
      setShown({ name: inv.name, mobile: r.mobile, mpin: r.mpin });
      setInv({ name: '', mobile: '', role: 'sales', mpin: '' });
      setShow(false);
      qc.invalidateQueries({ queryKey: ['team'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const resetMpin = useMutation({
    mutationFn: (v: { id: number; name: string; mobile: string; mpin: string }) =>
      api.post<{ id: number; mobile: string; mpin: string }>(`/admin/team/${v.id}/mpin`, { mpin: v.mpin, mobile: v.mobile || undefined }),
    onSuccess: (r, v) => {
      setShown({ name: v.name, mobile: r.mobile, mpin: r.mpin });
      setReset(null);
      qc.invalidateQueries({ queryKey: ['team'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const upd = useMutation({
    mutationFn: (v: { id: number; body: Record<string, unknown> }) => api.put(`/admin/team/${v.id}`, v.body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
    onError: (e: Error) => toast(e.message, 'error'),
  });
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Admin users" subtitle="People at Cyberzio who can use this admin panel" actions={can('team') && <Button onClick={() => setShow((v) => !v)}>+ Add member</Button>} />
      {shown && (
        <Card>
          <CardTitle>MPIN for {shown.name}</CardTitle>
          <p className="mt-2 text-sm text-zinc-600">
            Sign-in: mobile <span className="font-semibold">+91 {shown.mobile}</span> and MPIN{' '}
            <span className="font-mono text-lg font-bold tracking-widest">{shown.mpin}</span>
          </p>
          <p className="mt-1 text-sm text-zinc-600">Shown only now. Tell it to them in person or by phone; they can change it under My account.</p>
          <Button className="mt-3" variant="secondary" onClick={() => setShown(null)}>
            Done
          </Button>
        </Card>
      )}
      {reset && (
        <Card>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              resetMpin.mutate(reset);
            }}
          >
            <p className="w-full text-sm font-semibold">Set a new MPIN for {reset.name}</p>
            <Field label="Mobile number" required>
              <Input type="tel" inputMode="numeric" value={reset.mobile} onChange={(e) => setReset({ ...reset, mobile: e.target.value })} required />
            </Field>
            <Field label="New 6-digit MPIN" required>
              <Input inputMode="numeric" autoComplete="off" maxLength={6} value={reset.mpin} onChange={(e) => setReset({ ...reset, mpin: digits(e.target.value, 6) })} required />
            </Field>
            <Button type="button" variant="secondary" onClick={() => setReset({ ...reset, mpin: generateMpin() })}>
              Generate
            </Button>
            <Button type="submit" disabled={resetMpin.isPending || reset.mpin.length !== 6 || !!resetIssue}>
              Save MPIN
            </Button>
            <Button type="button" variant="secondary" onClick={() => setReset(null)}>
              Cancel
            </Button>
            {resetIssue && <p role="alert" className="w-full text-sm font-semibold text-alert">{resetIssue}</p>}
          </form>
        </Card>
      )}
      {show && (
        <Card>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              invite.mutate();
            }}
          >
            <Field label="Name" required>
              <Input value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} required />
            </Field>
            <Field label="Mobile number" required>
              <Input type="tel" inputMode="numeric" placeholder="10-digit mobile" value={inv.mobile} onChange={(e) => setInv({ ...inv, mobile: e.target.value })} required />
            </Field>
            <Field label="Role">
              <Select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>
                {Object.keys(CAN).map((r) => (
                  <option key={r} value={r} className="capitalize">
                    {r}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="First 6-digit MPIN" required>
              <Input inputMode="numeric" autoComplete="off" maxLength={6} value={inv.mpin} onChange={(e) => setInv({ ...inv, mpin: digits(e.target.value, 6) })} required />
            </Field>
            <Button type="button" variant="secondary" onClick={() => setInv({ ...inv, mpin: generateMpin() })}>
              Generate
            </Button>
            <Button type="submit" disabled={invite.isPending || inv.mpin.length !== 6 || !!invIssue}>
              Add
            </Button>
            {invIssue && <p role="alert" className="w-full text-sm font-semibold text-alert">{invIssue}</p>}
          </form>
        </Card>
      )}
      <TableCard>
        <DataTable>
          <THead>
            <tr>
              <TH>Name</TH>
              <TH>Role</TH>
              <TH>2-step sign-in</TH>
              <TH>Last active</TH>
              <TH>Can</TH>
              <TH> </TH>
            </tr>
          </THead>
          <TBody>
            {data?.users.map((u) => (
              <tr key={u.id} className={u.isActive ? '' : 'opacity-50'}>
                <TD>
                  {u.name}
                  <div className="text-xs text-zinc-500">{u.mobile ? `+91 ${u.mobile}` : 'No mobile yet'}</div>
                  {!u.canSignIn && <div className="text-xs font-semibold text-alert">Cannot sign in until an MPIN is set</div>}
                </TD>
                <TD>
                  {can('team') ? (
                    <Select aria-label="Role" value={u.role} onChange={(e) => upd.mutate({ id: u.id, body: { role: e.target.value } })}>
                      {Object.keys(CAN).map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <span className="capitalize">{u.role}</span>
                  )}
                </TD>
                <TD>
                  <Badge variant={u.totpEnabled ? 'open' : 'renewed'}>{u.totpEnabled ? 'On' : 'Off'}</Badge>
                </TD>
                <TD>{dateTime(u.lastActiveAt)}</TD>
                <TD className="text-sm">{CAN[u.role]}</TD>
                <TD>
                  {can('team') && (
                    <div className="flex gap-3">
                      <button type="button" className="text-xs underline" onClick={() => setReset({ id: u.id, name: u.name, mobile: u.mobile ?? '', mpin: '' })}>
                        {u.canSignIn ? 'Reset MPIN' : 'Set MPIN'}
                      </button>
                      <button type="button" className="text-xs underline" onClick={() => upd.mutate({ id: u.id, body: { isActive: !u.isActive } })}>
                        {u.isActive ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  )}
                </TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
      </TableCard>
      {!!data?.audit.length && (
        <TableCard>
          <div className="px-5 pt-[18px] pb-2">
            <CardTitle>Recent admin actions</CardTitle>
          </div>
          <DataTable>
            <THead>
              <tr>
                <TH>Time</TH>
                <TH>Who</TH>
                <TH>Action</TH>
              </tr>
            </THead>
            <TBody>
              {data.audit.map((a) => (
                <tr key={a.id}>
                  <TD>{dateTime(a.at)}</TD>
                  <TD>{a.who}</TD>
                  <TD>
                    {a.action.replace(/_/g, ' ').toLowerCase()} · {a.entity} {a.entityId}
                    {a.details && 'reason' in a.details ? <span className="text-zinc-500"> · reason: {String(a.details.reason)}</span> : null}
                  </TD>
                </tr>
              ))}
            </TBody>
          </DataTable>
        </TableCard>
      )}
    </div>
  );
}
