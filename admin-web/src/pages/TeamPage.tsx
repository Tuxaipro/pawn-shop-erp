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

const CAN: Record<string, string> = {
  owner: 'Everything',
  sales: 'CRM, clients (view)',
  support: 'Clients, migrations, login-as with reason',
  finance: 'Billing, gateways, refunds',
};

interface Team {
  users: { id: number; name: string; email: string; role: string; totpEnabled: boolean; isActive: boolean; lastActiveAt: string | null }[];
  audit: { id: number; at: string; who: string; action: string; entity: string; entityId: string | null; details: Record<string, unknown> | null }[];
}

export function TeamPage() {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['team'], queryFn: () => api.get<Team>('/admin/team') });
  const [inv, setInv] = useState({ name: '', email: '', role: 'sales' });
  const [show, setShow] = useState(false);
  const invite = useMutation({
    mutationFn: () => api.post('/admin/team', inv),
    onSuccess: () => {
      toast('Invited; they get a temporary password by email', 'success');
      setShow(false);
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
      <PageTitle title="Admin users" subtitle="People at Cyberzio who can use this admin panel" actions={can('team') && <Button onClick={() => setShow((v) => !v)}>+ Invite</Button>} />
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
            <Field label="Email" required>
              <Input type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} required />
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
            <Button type="submit" disabled={invite.isPending}>
              Invite
            </Button>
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
                  <div className="text-xs text-zinc-500">{u.email}</div>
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
                    <button type="button" className="text-xs underline" onClick={() => upd.mutate({ id: u.id, body: { isActive: !u.isActive } })}>
                      {u.isActive ? 'Disable' : 'Enable'}
                    </button>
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
