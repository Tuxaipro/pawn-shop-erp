import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { printSection } from '../../lib/printSection';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type PaymentMode,
  type Vendor,
  type VendorLedger,
  type VendorLedgerRow,
  vendorTxnApi,
  vendorsApi,
} from '../../api/vendors';
import { PageHeader } from '../../components/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { Stat } from '../../components/ui/Stat';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import { formatDateIN } from '../../lib/formatDate';
import { formatMoneyIN } from '../../lib/formatNumber';
import { todayInIndia } from '../../lib/todayIndia';

/** Owner, branch manager and accountant manage vendors; the auditor only reads. */
const MANAGE_ROLES = ['SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT'];

const emptyVendor = { name: '', mobileNo: '', gstin: '', address: '', openingBalance: '' };
type VendorForm = typeof emptyVendor;

type TxnKind = 'bill' | 'payment';

/** Quote a CSV cell. */
function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function VendorsPage() {
  const { t } = useTranslation(['vendors', 'common']);
  const { branchId } = useBranch();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canManage = MANAGE_ROLES.includes(user?.role ?? '');

  const [showInactive, setShowInactive] = useState(false);
  const [formMode, setFormMode] = useState<'add' | 'edit' | null>(null);
  const [form, setForm] = useState<VendorForm>(emptyVendor);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [range, setRange] = useState({ fromDate: '', toDate: '' });
  const [txnKind, setTxnKind] = useState<TxnKind | null>(null);
  /** The bill or payment being corrected (null when adding a new one). */
  const [editing, setEditing] = useState<VendorLedgerRow | null>(null);
  const [txn, setTxn] = useState({
    txnDate: todayInIndia(),
    amount: '',
    paymentMode: 'cash' as PaymentMode,
    reference: '',
    description: '',
  });

  const { data: list, isLoading } = useQuery({
    queryKey: ['vendors', branchId, showInactive],
    queryFn: () => vendorsApi.list(branchId, showInactive),
  });

  const { data: ledger } = useQuery({
    queryKey: ['vendors', 'ledger', selectedId, range.fromDate, range.toDate],
    queryFn: () => vendorsApi.ledger(selectedId!, range.fromDate || undefined, range.toDate || undefined),
    enabled: selectedId != null,
  });

  const vendorBranchId = ledger?.vendor.branchId ?? branchId;
  const isCashPayment = txnKind === 'payment' && txn.paymentMode === 'cash';
  const { data: cash } = useQuery({
    queryKey: ['vendors', 'cash-available', vendorBranchId, txn.txnDate],
    queryFn: () => vendorTxnApi.cashAvailable(vendorBranchId, txn.txnDate),
    enabled: isCashPayment && /^\d{4}-\d{2}-\d{2}$/.test(txn.txnDate),
  });
  // A cash payment being corrected on the same date is already out of the drawer figure.
  const addBack =
    editing && editing.kind === 'payment' && editing.paymentMode === 'cash' && editing.txnDate === txn.txnDate
      ? editing.amount
      : 0;
  const drawerAvailable = cash ? Math.round((cash.drawerCash + addBack) * 100) / 100 : null;
  const cashShort = isCashPayment && drawerAvailable != null && Number(txn.amount) > drawerAvailable + 0.001;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['vendors'] });
    // Cash payments change the day book.
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
  };

  const saveVendor = useMutation({
    mutationFn: () => {
      const data = {
        name: form.name.trim(),
        mobileNo: form.mobileNo.trim(),
        gstin: form.gstin.trim().toUpperCase(),
        address: form.address.trim(),
        openingBalance: Number(form.openingBalance) || 0,
      };
      return formMode === 'edit' && selectedId != null
        ? vendorsApi.update(selectedId, data)
        : vendorsApi.create(branchId, data);
    },
    onSuccess: (v) => {
      invalidate();
      setFormMode(null);
      setForm(emptyVendor);
      setSelectedId(v.id);
    },
  });

  const setActive = useMutation({
    mutationFn: (v: Vendor) => vendorsApi.setActive(v.id, !v.isActive),
    onSuccess: invalidate,
  });

  const saveTxn = useMutation({
    mutationFn: () => {
      const base = {
        txnDate: txn.txnDate,
        amount: Number(txn.amount),
        reference: txn.reference.trim(),
        description: txn.description.trim(),
      };
      if (editing) {
        return vendorTxnApi.update(selectedId!, editing.id, {
          ...base,
          ...(txnKind === 'payment' ? { paymentMode: txn.paymentMode } : {}),
        });
      }
      return txnKind === 'payment'
        ? vendorsApi.addPayment(selectedId!, { ...base, paymentMode: txn.paymentMode })
        : vendorsApi.addBill(selectedId!, base);
    },
    onSuccess: () => {
      invalidate();
      closeTxnForm();
    },
  });

  const deleteTxn = useMutation({
    mutationFn: (r: VendorLedgerRow) => vendorTxnApi.remove(selectedId!, r.id),
    onSuccess: invalidate,
  });

  function closeTxnForm() {
    setTxnKind(null);
    setEditing(null);
    setTxn((f) => ({ ...f, txnDate: todayInIndia(), amount: '', reference: '', description: '' }));
  }

  function startNewTxn(kind: TxnKind) {
    setEditing(null);
    setTxn((f) => ({ ...f, txnDate: todayInIndia(), amount: '', reference: '', description: '' }));
    setTxnKind(kind);
  }

  function startEditTxn(r: VendorLedgerRow) {
    setEditing(r);
    setTxn({
      txnDate: r.txnDate,
      amount: String(r.amount),
      paymentMode: r.paymentMode ?? 'cash',
      reference: r.reference,
      description: r.description,
    });
    setTxnKind(r.kind);
  }

  function confirmDeleteTxn(r: VendorLedgerRow) {
    if (window.confirm(t('txn.delete_confirm', { amount: formatMoneyIN(r.amount) }))) deleteTxn.mutate(r);
  }

  const vendors = list?.items ?? [];
  const selected = ledger?.vendor ?? vendors.find((v) => v.id === selectedId) ?? null;

  function startEdit(v: Vendor) {
    setSelectedId(v.id);
    setForm({
      name: v.name,
      mobileNo: v.mobileNo,
      gstin: v.gstin,
      address: v.address,
      openingBalance: String(v.openingBalance || ''),
    });
    setFormMode('edit');
  }

  function submitVendor(e: FormEvent) {
    e.preventDefault();
    saveVendor.mutate();
  }

  function submitTxn(e: FormEvent) {
    e.preventDefault();
    saveTxn.mutate();
  }

  function downloadCsv(l: VendorLedger) {
    const head = [
      t('ledger.date'),
      t('ledger.type'),
      t('ledger.reference'),
      t('ledger.description'),
      t('ledger.mode'),
      t('ledger.bill'),
      t('ledger.payment'),
      t('ledger.balance'),
    ];
    const lines = [
      head,
      [l.fromDate ?? '', t('detail.opening_row'), '', '', '', '', '', l.openingBalance],
      ...l.items.map((r) => [
        r.txnDate,
        t(`kinds.${r.kind}`),
        r.reference,
        r.description,
        r.paymentMode ? t(`modes.${r.paymentMode}`) : '',
        r.bill || '',
        r.payment || '',
        r.balance,
      ]),
      [l.toDate ?? '', t('detail.closing_row'), '', '', '', l.totalBills, l.totalPayments, l.closingBalance],
    ];
    const csv = lines.map((row) => row.map(csvCell).join(',')).join('\n');
    // BOM so Excel opens Indian-language text correctly.
    const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vendor-${l.vendor.id}-ledger.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          canManage && (
            <Button
              type="button"
              onClick={() => {
                setForm(emptyVendor);
                setFormMode('add');
              }}
              data-testid="add-vendor"
            >
              + {t('add_vendor')}
            </Button>
          )
        }
      />

      {!canManage && <p className="mb-4 text-sm text-ink-2">{t('read_only')}</p>}

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Stat label={t('total_due')} value={formatMoneyIN(list?.totalDue ?? 0)} />
        <Stat label={t('vendor_count')} value={vendors.filter((v) => v.isActive).length} />
      </div>

      {formMode && canManage && (
        <Card className="mb-5 max-w-3xl">
          <CardTitle>{formMode === 'edit' ? t('form.edit_title') : t('form.add_title')}</CardTitle>
          <form onSubmit={submitVendor} className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label={t('form.name')}>
              <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required />
            </Field>
            <Field label={t('form.mobile')}>
              <Input
                inputMode="numeric"
                maxLength={10}
                pattern="\d{10}"
                value={form.mobileNo}
                onChange={(e) => setForm((f) => ({ ...f, mobileNo: e.target.value.replace(/\D/g, '') }))}
              />
            </Field>
            <Field label={t('form.gstin')}>
              <Input
                maxLength={15}
                value={form.gstin}
                onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))}
              />
            </Field>
            <Field label={t('form.opening_balance')}>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.openingBalance}
                onChange={(e) => setForm((f) => ({ ...f, openingBalance: e.target.value }))}
              />
            </Field>
            <Field label={t('form.address')} className="sm:col-span-2">
              <Textarea
                rows={2}
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              />
            </Field>
            <p className="text-xs text-ink-2 sm:col-span-2">{t('form.opening_hint')}</p>
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" disabled={saveVendor.isPending || !form.name.trim()}>
                {t('form.save')}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setFormMode(null)}>
                {t('form.cancel')}
              </Button>
            </div>
            {saveVendor.error && (
              <p className="text-sm text-red-700 sm:col-span-2">{(saveVendor.error as Error).message}</p>
            )}
          </form>
        </Card>
      )}

      <label className="mb-3 flex items-center gap-2 text-sm text-ink-2">
        <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
        {t('show_inactive')}
      </label>

      <TableCard className="mb-6">
        <DataTable>
          <THead>
            <tr>
              <TH>{t('cols.name')}</TH>
              <TH>{t('cols.mobile')}</TH>
              <TH>{t('cols.gstin')}</TH>
              <TH>{t('cols.last_entry')}</TH>
              <TH>{t('cols.status')}</TH>
              <TH className="text-right">{t('cols.balance_due')}</TH>
              <TH>{t('cols.actions')}</TH>
            </tr>
          </THead>
          <TBody>
            {isLoading ? (
              <tr>
                <TD colSpan={7} className="text-zinc-500">{t('common:loading')}</TD>
              </tr>
            ) : vendors.length === 0 ? (
              <tr>
                <TD colSpan={7} className="text-zinc-500">{t('empty')}</TD>
              </tr>
            ) : (
              vendors.map((v) => (
                <tr key={v.id} className={v.id === selectedId ? 'bg-row' : undefined}>
                  <TD className="font-semibold">{v.name}</TD>
                  <TD>{v.mobileNo || '—'}</TD>
                  <TD>{v.gstin || '—'}</TD>
                  <TD>{v.lastTxnDate ? formatDateIN(v.lastTxnDate) : '—'}</TD>
                  <TD>
                    <Badge variant={v.isActive ? 'green' : 'grey'}>
                      {v.isActive ? t('status.active') : t('status.inactive')}
                    </Badge>
                  </TD>
                  <TD className="text-right tabular-nums">{formatMoneyIN(v.balanceDue)}</TD>
                  <TD>
                    <div className="flex gap-3">
                      <Button type="button" variant="plain" onClick={() => setSelectedId(v.id)}>
                        {t('detail.ledger')}
                      </Button>
                      {canManage && (
                        <Button type="button" variant="plain" onClick={() => startEdit(v)}>
                          {t('detail.edit')}
                        </Button>
                      )}
                    </div>
                  </TD>
                </tr>
              ))
            )}
          </TBody>
        </DataTable>
      </TableCard>

      {selected && (
        <Card className="print-area" data-testid="vendor-ledger">
          <CardTitle
            actions={
              <div className="flex flex-wrap gap-2 print:hidden">
                {canManage && selected.isActive && (
                  <>
                    <Button type="button" size="sm" onClick={() => startNewTxn('bill')}>
                      + {t('detail.add_bill')}
                    </Button>
                    <Button type="button" size="sm" onClick={() => startNewTxn('payment')}>
                      + {t('detail.add_payment')}
                    </Button>
                  </>
                )}
                {ledger && (
                  <>
                    <Button type="button" size="sm" variant="secondary" onClick={() => downloadCsv(ledger)}>
                      {t('detail.download_csv')}
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={printSection}>
                      {t('detail.print')}
                    </Button>
                  </>
                )}
                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    variant={selected.isActive ? 'danger' : 'secondary'}
                    disabled={setActive.isPending}
                    onClick={() => {
                      if (!selected.isActive || window.confirm(t('detail.deactivate_confirm'))) {
                        setActive.mutate(selected);
                      }
                    }}
                  >
                    {selected.isActive ? t('detail.deactivate') : t('detail.activate')}
                  </Button>
                )}
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedId(null)}>
                  {t('detail.back')}
                </Button>
              </div>
            }
          >
            {selected.name}
          </CardTitle>
          <p className="mt-1 text-sm text-ink-2">
            {[selected.mobileNo, selected.gstin && `GSTIN ${selected.gstin}`, selected.address].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-2 text-lg font-semibold">
            {t('cols.balance_due')}: <span className="tabular-nums">{formatMoneyIN(selected.balanceDue)}</span>
          </p>

          {txnKind && canManage && (
            <form onSubmit={submitTxn} className="mt-4 grid gap-3 rounded-lg border border-line p-4 sm:grid-cols-3 print:hidden">
              <p className="font-semibold sm:col-span-3">
                {editing
                  ? txnKind === 'bill'
                    ? t('txn.edit_bill_title')
                    : t('txn.edit_payment_title')
                  : txnKind === 'bill'
                    ? t('txn.bill_title')
                    : t('txn.payment_title')}
              </p>
              <Field label={t('txn.date')}>
                <Input
                  type="date"
                  value={txn.txnDate}
                  onChange={(e) => setTxn((f) => ({ ...f, txnDate: e.target.value }))}
                  required
                />
              </Field>
              <Field label={t('txn.amount')}>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={txn.amount}
                  onChange={(e) => setTxn((f) => ({ ...f, amount: e.target.value }))}
                  required
                />
              </Field>
              {txnKind === 'payment' && (
                <Field label={t('txn.mode')}>
                  <Select
                    value={txn.paymentMode}
                    onChange={(e) => setTxn((f) => ({ ...f, paymentMode: e.target.value as PaymentMode }))}
                  >
                    <option value="cash">{t('modes.cash')}</option>
                    <option value="bank">{t('modes.bank')}</option>
                    <option value="upi">{t('modes.upi')}</option>
                  </Select>
                </Field>
              )}
              <Field label={t('txn.reference')}>
                <Input value={txn.reference} onChange={(e) => setTxn((f) => ({ ...f, reference: e.target.value }))} />
              </Field>
              <Field label={t('txn.description')} className="sm:col-span-2">
                <Input
                  value={txn.description}
                  onChange={(e) => setTxn((f) => ({ ...f, description: e.target.value }))}
                />
              </Field>
              {isCashPayment && (
                <p className="text-xs text-ink-2 sm:col-span-3">
                  {t('txn.cash_hint')}
                  {drawerAvailable != null && <> {t('txn.drawer_cash', { amount: formatMoneyIN(drawerAvailable) })}</>}
                </p>
              )}
              {cashShort && (
                <p className="text-sm font-semibold text-red-700 sm:col-span-3" role="alert">
                  {t('txn.cash_over', { amount: formatMoneyIN(drawerAvailable ?? 0) })}
                </p>
              )}
              {editing && <p className="text-xs text-ink-2 sm:col-span-3">{t('txn.edit_hint')}</p>}
              <div className="flex gap-2 sm:col-span-3">
                <Button type="submit" disabled={saveTxn.isPending || !(Number(txn.amount) > 0) || cashShort}>
                  {t('txn.save')}
                </Button>
                <Button type="button" variant="secondary" onClick={closeTxnForm}>
                  {t('form.cancel')}
                </Button>
              </div>
              {saveTxn.error && <p className="text-sm text-red-700 sm:col-span-3">{(saveTxn.error as Error).message}</p>}
            </form>
          )}

          <div className="mt-4 flex flex-wrap items-end gap-3 print:hidden">
            <Field label={t('detail.from')}>
              <Input
                type="date"
                value={range.fromDate}
                onChange={(e) => setRange((r) => ({ ...r, fromDate: e.target.value }))}
              />
            </Field>
            <Field label={t('detail.to')}>
              <Input type="date" value={range.toDate} onChange={(e) => setRange((r) => ({ ...r, toDate: e.target.value }))} />
            </Field>
            {(range.fromDate || range.toDate) && (
              <Button type="button" variant="ghost" onClick={() => setRange({ fromDate: '', toDate: '' })}>
                {t('detail.clear')}
              </Button>
            )}
          </div>

          <TableCard className="mt-4 border-0 shadow-none">
            <DataTable>
              <THead>
                <tr>
                  <TH>{t('ledger.date')}</TH>
                  <TH>{t('ledger.type')}</TH>
                  <TH>{t('ledger.reference')}</TH>
                  <TH>{t('ledger.description')}</TH>
                  <TH>{t('ledger.mode')}</TH>
                  <TH className="text-right">{t('ledger.bill')}</TH>
                  <TH className="text-right">{t('ledger.payment')}</TH>
                  <TH className="text-right">{t('ledger.balance')}</TH>
                  {canManage && <TH className="print:hidden">{t('cols.actions')}</TH>}
                </tr>
              </THead>
              <TBody>
                <tr>
                  <TD>{ledger?.fromDate ? formatDateIN(ledger.fromDate) : '—'}</TD>
                  <TD colSpan={6} className="font-semibold">{t('detail.opening_row')}</TD>
                  <TD className="text-right tabular-nums">{formatMoneyIN(ledger?.openingBalance ?? 0)}</TD>
                  {canManage && <TD className="print:hidden">{null}</TD>}
                </tr>
                {(ledger?.items ?? []).length === 0 ? (
                  <tr>
                    <TD colSpan={canManage ? 9 : 8} className="text-zinc-500">{t('ledger.empty')}</TD>
                  </tr>
                ) : (
                  ledger!.items.map((r) => (
                    <tr key={r.id}>
                      <TD className="whitespace-nowrap">{formatDateIN(r.txnDate)}</TD>
                      <TD>{t(`kinds.${r.kind}`)}</TD>
                      <TD>{r.reference || '—'}</TD>
                      <TD>{r.description || '—'}</TD>
                      <TD>{r.paymentMode ? t(`modes.${r.paymentMode}`) : '—'}</TD>
                      <TD className="text-right tabular-nums">{r.bill ? formatMoneyIN(r.bill) : ''}</TD>
                      <TD className="text-right tabular-nums">{r.payment ? formatMoneyIN(r.payment) : ''}</TD>
                      <TD className="text-right tabular-nums">{formatMoneyIN(r.balance)}</TD>
                      {canManage && (
                        <TD className="print:hidden">
                          <div className="flex gap-3">
                            <Button type="button" variant="plain" onClick={() => startEditTxn(r)}>
                              {t('detail.edit')}
                            </Button>
                            <Button
                              type="button"
                              variant="plain"
                              disabled={deleteTxn.isPending}
                              onClick={() => confirmDeleteTxn(r)}
                            >
                              {t('txn.delete')}
                            </Button>
                          </div>
                        </TD>
                      )}
                    </tr>
                  ))
                )}
                <tr className="font-semibold">
                  <TD>{ledger?.toDate ? formatDateIN(ledger.toDate) : '—'}</TD>
                  <TD colSpan={4}>{t('detail.closing_row')}</TD>
                  <TD className="text-right tabular-nums">{formatMoneyIN(ledger?.totalBills ?? 0)}</TD>
                  <TD className="text-right tabular-nums">{formatMoneyIN(ledger?.totalPayments ?? 0)}</TD>
                  <TD className="text-right tabular-nums">{formatMoneyIN(ledger?.closingBalance ?? 0)}</TD>
                  {canManage && <TD className="print:hidden">{null}</TD>}
                </tr>
              </TBody>
            </DataTable>
          </TableCard>
          {deleteTxn.error && <p className="mt-2 text-sm text-red-700">{(deleteTxn.error as Error).message}</p>}
        </Card>
      )}
    </div>
  );
}
