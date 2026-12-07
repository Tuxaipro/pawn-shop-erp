import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { branchesApi, type BranchProfileInput, type BranchRecord } from '../../api/branches';
import { LANGUAGES } from '../../lib/languages';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { RowActions } from '../../components/ui/RowActions';
import { Card } from '../../components/ui/Card';
import { Field, Input, Select } from '../../components/ui/Input';
import { Section } from '../../components/ui/Section';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';

type BranchForm = {
  code: string;
  name: string;
  address: string;
  landline: string;
  phone: string;
  whatsapp: string;
  state: string;
  licenceNo: string;
  licenceExpiry: string;
  interestCapMonthly: string;
  receiptLanguage: string;
};

const emptyForm = (): BranchForm => ({
  code: '',
  name: '',
  address: '',
  landline: '',
  phone: '',
  whatsapp: '',
  state: '',
  licenceNo: '',
  licenceExpiry: '',
  interestCapMonthly: '',
  receiptLanguage: '',
});

function branchToForm(b: BranchRecord): BranchForm {
  return {
    code: b.code,
    name: b.name,
    address: b.address ?? '',
    landline: b.landline ?? '',
    phone: b.phone ?? '',
    whatsapp: b.whatsapp ?? '',
    state: b.state ?? '',
    licenceNo: b.licenceNo ?? '',
    licenceExpiry: b.licenceExpiry ?? '',
    interestCapMonthly: b.interestCapMonthly == null ? '' : String(b.interestCapMonthly),
    receiptLanguage: b.receiptLanguage ?? '',
  };
}

export function SettingsBranchesPage() {
  const { t } = useTranslation(['settings', 'common']);
  const { user } = useAuth();
  const { refreshBranches, branchId, setBranchId } = useBranch();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<BranchForm>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);

  const { data: branches = [], isLoading } = useQuery({
    queryKey: ['branches', 'all'],
    queryFn: () => branchesApi.list(true),
  });

  const resetForm = () => {
    setForm(emptyForm());
    setEditingId(null);
    setShowForm(false);
    setError('');
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const profile = {
        name: form.name.trim(),
        address: form.address.trim(),
        landline: form.landline.trim(),
        phone: form.phone.trim(),
        whatsapp: form.whatsapp.trim(),
        state: (form.state || null) as BranchProfileInput['state'],
        licenceNo: form.licenceNo.trim() || null,
        licenceExpiry: form.licenceExpiry || null,
        interestCapMonthly: form.interestCapMonthly.trim() ? Number(form.interestCapMonthly) : null,
        receiptLanguage: form.receiptLanguage || null,
      };
      if (editingId) return branchesApi.update(editingId, profile);
      return branchesApi.create({ code: form.code.trim().toUpperCase(), ...profile });
    },
    onSuccess: async () => {
      resetForm();
      await queryClient.invalidateQueries({ queryKey: ['branches'] });
      await refreshBranches();
    },
    onError: (e: Error) => setError(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => branchesApi.delete(id),
    onSuccess: async (_data, deletedId) => {
      if (editingId === deletedId) resetForm();
      await queryClient.invalidateQueries({ queryKey: ['branches'] });
      const list = await branchesApi.list();
      if (branchId === deletedId && list.length > 0) {
        setBranchId(list[0].id);
      }
      await refreshBranches();
    },
    onError: (e: Error) => setError(e.message),
  });

  if (user?.role !== 'SUPER_ADMIN') {
    return <Alert>{t('common:branches.errors.forbidden')}</Alert>;
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim() || (!editingId && !form.code.trim())) {
      setError(t('common:branches.errors.required'));
      return;
    }
    saveMutation.mutate();
  };

  return (
    <div>
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}


      <div className="mb-4 flex justify-end">
        <Button
          type="button"
          data-testid="add-branch"
          className="bg-gold text-navy hover:bg-[#d9a93c]"
          onClick={() => {
            setForm(emptyForm());
            setEditingId(null);
            setShowForm(true);
          }}
        >
          + {t('branches.add_button')}
        </Button>
      </div>
      <Section title={t('common:branches.list_title')}>
        {isLoading ? (
          <p className="text-sm text-zinc-500">{t('common:loading')}</p>
        ) : (
          <TableCard>
            <DataTable>
              <THead>
                <tr>
                  <TH>{t('branches.branch_name')}</TH>
                  <TH>{t('common:branches.fields.address')}</TH>
                  <TH>{t('common:branches.fields.mobile')}</TH>
                  <TH>{t('branches.licence_col')}</TH>
                  <TH>{t('common:branches.fields.status')}</TH>
                  <TH />
                </tr>
              </THead>
              <TBody>
                {branches.map((b) => (
                  <tr key={b.id}>
                    <TD>
                      <span className="font-semibold">{b.name}</span>
                      <span className="block text-xs text-ink-2">{b.code}</span>
                    </TD>
                    <TD className="max-w-[220px] truncate">{b.address || '—'}</TD>
                    <TD>{b.phone || b.whatsapp || '—'}</TD>
                    <TD>
                      {b.licenceNo ? (
                        <>
                          <span className="block">{b.licenceNo}</span>
                          {b.licenceExpiry && (
                            <Badge variant={Date.parse(b.licenceExpiry) - Date.now() < 60 * 86_400_000 ? 'amber' : 'green'}>
                              {t('branches.licence_till', { date: b.licenceExpiry.slice(0, 10).split('-').reverse().join('-') })}
                            </Badge>
                          )}
                        </>
                      ) : (
                        <Badge variant="red">{t('branches.licence_missing')}</Badge>
                      )}
                    </TD>
                    <TD>
                      <Badge variant={b.isActive !== false ? 'open' : 'closed'}>
                        {b.isActive !== false ? t('common:branches.status_active') : t('common:branches.status_inactive')}
                      </Badge>
                    </TD>
                    <TD>
                      <RowActions
                        onEdit={() => {
                          setEditingId(b.id);
                          setShowForm(true);
                          setForm(branchToForm(b));
                          setError('');
                        }}
                        onDelete={() => deleteMutation.mutate(b.id)}
                        showDelete={b.isActive !== false}
                        deleteTitle={t('common:branches.confirm_delete_title')}
                        deleteMessage={t('common:branches.confirm_delete_message', {
                          name: b.name,
                          code: b.code,
                        })}
                      />
                    </TD>
                  </tr>
                ))}
              </TBody>
            </DataTable>
          </TableCard>
        )}
      </Section>

      {(showForm || editingId) && (
      <Card className="mt-6 p-4">
        <h2 className="text-sm font-semibold text-zinc-950">
          {editingId ? t('common:branches.edit_title') : t('common:branches.add_title')}
        </h2>
        <p className="mt-1 text-sm text-zinc-500">{t('common:branches.profile_hint')}</p>
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {!editingId && (
            <Field label={t('common:branches.fields.code')} className="max-w-xs" required>
              <Input
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                placeholder="NORTH"
                maxLength={20}
                required
              />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={t('branches.branch_name')} className="sm:col-span-2" required>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Main"
                maxLength={100}
                required
              />
              <p className="mt-1 text-xs text-zinc-500">{t('branches.branch_name_hint')}</p>
            </Field>
            <Field label={t('common:branches.fields.address')} className="sm:col-span-2 lg:col-span-3">
              <Input
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                maxLength={250}
              />
            </Field>
            <Field label={t('common:branches.fields.landline')}>
              <Input value={form.landline} onChange={(e) => setForm((f) => ({ ...f, landline: e.target.value }))} maxLength={30} />
            </Field>
            <Field label={t('common:branches.fields.mobile')}>
              <Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} maxLength={20} />
            </Field>
            <Field label={t('common:branches.fields.whatsapp')}>
              <Input value={form.whatsapp} onChange={(e) => setForm((f) => ({ ...f, whatsapp: e.target.value }))} maxLength={20} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Field label={t('branches.state')}>
              <Select value={form.state} onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}>
                <option value="">—</option>
                <option value="TN">Tamil Nadu</option>
                <option value="KL">Kerala</option>
                <option value="KA">Karnataka</option>
                <option value="AP">Andhra Pradesh</option>
              </Select>
            </Field>
            <Field label={t('branches.licence_no')}>
              <Input value={form.licenceNo} onChange={(e) => setForm((f) => ({ ...f, licenceNo: e.target.value }))} maxLength={60} />
            </Field>
            <Field label={t('branches.licence_expiry')}>
              <Input type="date" value={form.licenceExpiry} onChange={(e) => setForm((f) => ({ ...f, licenceExpiry: e.target.value }))} />
            </Field>
            <Field label={t('branches.interest_cap')}>
              <Input inputMode="decimal" value={form.interestCapMonthly} onChange={(e) => setForm((f) => ({ ...f, interestCapMonthly: e.target.value }))} placeholder={t('branches.interest_cap_placeholder')} />
            </Field>
            <Field label={t('branches.receipt_language')}>
              <Select value={form.receiptLanguage} onChange={(e) => setForm((f) => ({ ...f, receiptLanguage: e.target.value }))}>
                <option value="">{t('branches.receipt_language_default')}</option>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p className="text-sm text-ink-2">{t('branches.statutory_hint')}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? t('common:loading')
                : editingId
                  ? t('common:branches.save_button')
                  : t('common:branches.add_button')}
            </Button>
              <Button type="button" variant="secondary" onClick={resetForm}>
                {t('common:actions.cancel')}
              </Button>
          </div>
        </form>
      </Card>
      )}
    </div>
  );
}
