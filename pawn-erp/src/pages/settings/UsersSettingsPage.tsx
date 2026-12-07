import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { authApi, type CreateUserInput, type UserRecord } from '../../api/auth';
import { branchesApi } from '../../api/branches';
import { useAuth } from '../../context/AuthContext';
import { makeMpin, mpinOk } from '../../lib/mpin';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Field, Input, Select } from '../../components/ui/Input';
import { Section } from '../../components/ui/Section';
import { ApprovalRulesSummary, RoleCapabilities } from '../../components/settings/RoleSummaryCards';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';

const ROLES = [
  'SUPER_ADMIN',
  'BRANCH_MANAGER',
  'CASHIER',
  'APPRAISER',
  'ACCOUNTANT',
  'AUDITOR',
] as const;

const emptyForm = (): CreateUserInput => ({
  mobileNo: '',
  mpin: '',
  name: '',
  role: 'CASHIER',
  branchId: null,
  preferredLanguage: 'en',
});

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** A 6-digit MPIN box with a "Make one" button; shown in clear so the owner can tell the staff member. */
function MpinInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation('settings');
  return (
    <div className="flex gap-2">
      <Input
        data-testid="user-mpin"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        className="font-mono tracking-widest"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      />
      <Button type="button" variant="secondary" onClick={() => onChange(makeMpin())}>
        {t('security.users.generate')}
      </Button>
    </div>
  );
}

export function UsersSettingsPage() {
  const { t } = useTranslation(['settings', 'common']);
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [mpinFor, setMpinFor] = useState<UserRecord | null>(null);
  const [newMpin, setNewMpin] = useState('');

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['auth', 'users'],
    queryFn: () => authApi.listUsers(),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', 'all'],
    queryFn: () => branchesApi.list(true),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['auth', 'users'] });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editingId) {
        const { mpin: _mpin, ...rest } = form;
        return authApi.updateUser(editingId, rest);
      }
      return authApi.createUser(form);
    },
    onSuccess: () => {
      if (!editingId) setNotice(t('security.users.mpin_saved', { name: form.name.trim() }));
      setForm(emptyForm());
      setEditingId(null);
      setShowForm(false);
      setError('');
      invalidate();
    },
    onError: (e: Error) => setError(e.message),
  });

  const mpinMutation = useMutation({
    mutationFn: ({ id, mpin }: { id: number; mpin: string }) => authApi.setUserMpin(id, mpin),
    onSuccess: () => {
      setNotice(t('security.users.mpin_saved', { name: mpinFor?.name ?? '' }));
      setMpinFor(null);
      setNewMpin('');
      setError('');
      invalidate();
    },
    onError: (e: Error) => setError(e.message),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: number; isActive: boolean }) =>
      authApi.setUserActive(id, isActive),
    onSuccess: invalidate,
    onError: (e: Error) => setError(e.message),
  });

  if (user?.role !== 'SUPER_ADMIN') {
    return <Alert>{t('common:branches.errors.forbidden')}</Alert>;
  }

  const startEdit = (u: UserRecord) => {
    setMpinFor(null);
    setNotice('');
    setEditingId(u.id);
    setForm({
      mobileNo: u.mobileNo ?? '',
      mpin: '',
      name: u.name,
      role: u.role,
      branchId: u.branchId,
      preferredLanguage: u.preferredLanguage,
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setNotice('');
    if (!form.name.trim()) {
      setError(t('common:branches.errors.required'));
      return;
    }
    if (!form.mobileNo.trim()) {
      setError(t('security.users.mobile_required'));
      return;
    }
    if (!editingId && !mpinOk(form.mpin)) {
      setError(form.mpin ? t('common:mpin.rules') : t('security.users.mpin_required'));
      return;
    }
    saveMutation.mutate();
  };

  const submitMpin = (e: FormEvent) => {
    e.preventDefault();
    if (!mpinFor) return;
    if (!mpinOk(newMpin)) {
      setError(t('common:mpin.rules'));
      return;
    }
    mpinMutation.mutate({ id: mpinFor.id, mpin: newMpin });
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-ink-2">{t('security.users.hint')}</p>
        <Button
          type="button"
          data-testid="invite-user"
          onClick={() => {
            setEditingId(null);
            setMpinFor(null);
            setNotice('');
            setForm({ ...emptyForm(), mpin: makeMpin() });
            setShowForm(true);
          }}
          className="bg-gold text-navy hover:bg-[#d9a93c]"
        >
          + {t('security.users.add_title')}
        </Button>
      </div>
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {notice && (
        <div className="mb-4">
          <Alert variant="info">{notice}</Alert>
        </div>
      )}

      {mpinFor && (
        <Card className="mb-6 p-4">
          <h2 className="text-sm font-semibold text-zinc-950">{t('security.users.reset_title', { name: mpinFor.name })}</h2>
          <p className="mt-1 text-xs text-ink-2">{t('security.users.reset_hint', { name: mpinFor.name })}</p>
          <form onSubmit={submitMpin} className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label={t('security.users.mpin')} required>
              <MpinInput value={newMpin} onChange={setNewMpin} />
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit" disabled={mpinMutation.isPending}>
                {mpinMutation.isPending ? t('common:loading') : t('security.users.set_mpin')}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setMpinFor(null)}>
                {t('common:actions.cancel')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {(showForm || editingId) && (
      <Card className="mb-6 p-4">
        <h2 className="text-sm font-semibold text-zinc-950">
          {editingId ? t('security.users.edit_title') : t('security.users.add_title')}
        </h2>
        <form onSubmit={handleSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={t('security.users.name')} required>
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              required
            />
          </Field>
          <Field label={t('security.users.mobile')} required>
            <Input
              data-testid="user-mobile"
              type="tel"
              inputMode="numeric"
              maxLength={14}
              value={form.mobileNo}
              onChange={(e) => setForm((f) => ({ ...f, mobileNo: e.target.value.replace(/[^\d+\s-]/g, '') }))}
              required
            />
          </Field>
          {!editingId && (
            <div>
              <Field label={t('security.users.mpin')} required>
                <MpinInput value={form.mpin} onChange={(mpin) => setForm((f) => ({ ...f, mpin }))} />
              </Field>
              <p className="mt-1 text-xs text-ink-2">{t('security.users.mpin_hint')}</p>
            </div>
          )}
          <Field label={t('security.users.role')} required>
            <Select
              value={form.role}
              onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`security.roles.${r}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('security.users.branch')}>
            <Select
              value={form.branchId ?? ''}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  branchId: e.target.value ? Number(e.target.value) : null,
                }))
              }
            >
              <option value="">{t('security.users.no_branch')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end gap-2 sm:col-span-2">
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? t('common:loading') : t('common:actions.save')}
            </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setEditingId(null);
                  setShowForm(false);
                  setForm(emptyForm());
                }}
              >
                {t('common:actions.cancel')}
              </Button>
          </div>
        </form>
      </Card>
      )}

      <Section title={t('security.users.list_title')}>
        {isLoading ? (
          <p className="text-sm text-zinc-500">{t('common:loading')}</p>
        ) : (
          <TableCard>
            <DataTable>
              <THead>
                <tr>
                  <TH>{t('security.users.name')}</TH>
                  <TH>{t('security.users.mobile')}</TH>
                  <TH>{t('security.users.role')}</TH>
                  <TH>{t('security.users.branch')}</TH>
                  <TH>{t('security.users.status')}</TH>
                  <TH />
                </tr>
              </THead>
              <TBody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <TD>{u.name}</TD>
                    <TD className="font-mono">{u.mobileNo ?? '—'}</TD>
                    <TD>{t(`security.roles.${u.role}`)}</TD>
                    <TD>{u.branchName ?? '—'}</TD>
                    <TD>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={u.isActive ? 'open' : 'closed'}>
                          {u.isActive ? t('security.users.active') : t('security.users.inactive')}
                        </Badge>
                        {!u.hasMpin && <Badge variant="amber">{t('security.users.no_mpin')}</Badge>}
                        {u.lockedUntil && (
                          <Badge variant="red">{t('security.users.locked', { time: timeOf(u.lockedUntil) })}</Badge>
                        )}
                      </div>
                    </TD>
                    <TD>
                      <div className="flex gap-2">
                        <Button type="button" variant="secondary" onClick={() => startEdit(u)}>
                          {t('common:actions.edit')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          data-testid={`reset-mpin-${u.id}`}
                          onClick={() => {
                            setEditingId(null);
                            setShowForm(false);
                            setNotice('');
                            setMpinFor(u);
                            setNewMpin(makeMpin());
                          }}
                        >
                          {u.hasMpin ? t('security.users.reset_mpin') : t('security.users.set_mpin')}
                        </Button>
                        {u.id !== user.id && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() =>
                              toggleMutation.mutate({ id: u.id, isActive: !u.isActive })
                            }
                          >
                            {u.isActive
                              ? t('security.users.deactivate')
                              : t('security.users.activate')}
                          </Button>
                        )}
                      </div>
                    </TD>
                  </tr>
                ))}
              </TBody>
            </DataTable>
          </TableCard>
        )}
      </Section>
      <RoleCapabilities />
      <ApprovalRulesSummary />
    </div>
  );
}
