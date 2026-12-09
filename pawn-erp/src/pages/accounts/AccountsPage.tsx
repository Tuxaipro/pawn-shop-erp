import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountsApi } from '../../api/modules';
import { cashBookApi } from '../../api/accounts';
import { cn } from '../../lib/cn';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import {
  countsFromDenominations,
  denominationsFromCounts,
  emptyDenominationCounts,
  INR_DENOMINATIONS,
  sumDenominations,
} from '../../lib/cashDenominations';
import { formatDateIN, formatDateTimeIN, todayISOLocal } from '../../lib/formatDate';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input, Select } from '../../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';

type Tab = 'book' | 'close' | 'safe' | 'transfers';

function formatMoney(value: number) {
  return `${value < 0 ? '-' : ''}₹${Math.abs(value).toLocaleString('en-IN')}`;
}

function DenominationCountGrid({
  denomCounts,
  onCountChange,
  readOnlyItems,
}: {
  denomCounts?: Record<number, string>;
  onCountChange?: (denomination: number, value: string) => void;
  readOnlyItems?: Array<{ denomination: number; quantity: number; subtotal: number }>;
}) {
  const readOnly = Boolean(readOnlyItems);

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {INR_DENOMINATIONS.map((d) => {
        const qty = readOnly
          ? readOnlyItems?.find((item) => item.denomination === d)?.quantity ?? 0
          : Number(denomCounts?.[d]) || 0;
        const subtotal = readOnly
          ? readOnlyItems?.find((item) => item.denomination === d)?.subtotal ?? d * qty
          : d * qty;

        return (
          <div key={d} className="rounded-lg border border-zinc-200 bg-zinc-50/50 p-3">
            <p className="text-sm font-semibold text-zinc-900">₹{d.toLocaleString('en-IN')}</p>
            {readOnly ? (
              <p className="mt-2 text-xl font-semibold tabular-nums text-zinc-950">{qty}</p>
            ) : (
              <Input
                type="number"
                min="0"
                step="1"
                className="mt-2"
                value={denomCounts?.[d] ?? ''}
                onChange={(e) => onCountChange?.(d, e.target.value)}
              />
            )}
            <p className="mt-1 text-xs text-zinc-500 tabular-nums">{formatMoney(subtotal)}</p>
          </div>
        );
      })}
    </div>
  );
}

type CashPosition = {
  openingBalance?: number;
  cashInHand?: number;
  collections?: number;
  income?: number;
  expense?: number;
  pettyCash?: number;
  topUp?: number;
  closingBalance?: number | null;
  bookClosingBalance?: number;
  physicalCount?: number | null;
  closingVariance?: number | null;
  recommendedBankDeposit?: number | null;
  cashLimit?: number;
  cashOverLimit?: boolean;
  excessCash?: number;
  isClosed?: boolean;
  variance?: number | null;
  disbursements?: number;
  transfersIn?: number;
  transfersOut?: number;
  shopBankDeposits?: number;
  counterCash?: number;
  safeOpening?: number;
  safeBalance?: number;
  branchCashTotal?: number;
  vaultToSafe?: number;
  vaultFromSafe?: number;
  adjustments?: number;
  adjustmentsAdded?: number;
  adjustmentsRemoved?: number;
  vendorCashPayments?: number;
  /** Principal repaid to the bank in cash (re-pledge releases) */
  bankLoanCashRepayments?: number;
  denominations?: Array<{ denomination: number; quantity: number; subtotal: number }>;
};

/** Signed rupee amount: +₹100 / −₹100. */
function formatSigned(value: number) {
  return `${value < 0 ? '−' : '+'} ${formatMoney(Math.abs(value))}`;
}

export function AccountsPage() {
  const { t } = useTranslation(['accounts', 'common']);
  const { branchId, branches } = useBranch();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('close');
  const [date, setDate] = useState(todayISOLocal);
  const showTransfers = branches.length > 1;

  const [entryForm, setEntryForm] = useState({
    userName: '',
    description: '',
    category: '',
    amount: '',
  });
  const [openingForm, setOpeningForm] = useState({ openingBalance: '' });
  const [closeForm, setCloseForm] = useState({ notes: '' });
  const [denomCounts, setDenomCounts] = useState(emptyDenominationCounts);
  const [depositForm, setDepositForm] = useState({
    bankName: '',
    amount: '',
    reference: '',
    notes: '',
  });
  const [transferForm, setTransferForm] = useState({ toBranchId: '', amount: '', description: '' });
  const [vaultForm, setVaultForm] = useState<{ direction: 'to_vault' | 'from_vault'; amount: string; description: string }>({
    direction: 'to_vault',
    amount: '',
    description: '',
  });
  const [adjForm, setAdjForm] = useState<{ sign: 'add' | 'remove'; amount: string; reason: string }>({
    sign: 'remove',
    amount: '',
    reason: '',
  });
  // Cash adjustments: owner or branch manager only (the server checks this too).
  const canAdjust = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_MANAGER';
  const canMoveCash = ['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'ACCOUNTANT'].includes(user?.role ?? '');

  useEffect(() => {
    if (user?.name) {
      setEntryForm((f) => (f.userName ? f : { ...f, userName: user.name }));
    }
  }, [user?.name]);

  useEffect(() => {
    if (!showTransfers && tab === 'transfers') {
      setTab('book');
    }
  }, [showTransfers, tab]);

  const { data: cashPosition } = useQuery({
    queryKey: ['accounts', 'cash-position', branchId, date],
    queryFn: () => accountsApi.cashPosition(date, branchId),
  });

  const { data: ledger, isLoading } = useQuery({
    queryKey: ['accounts', 'ledger', branchId, date],
    queryFn: () => accountsApi.ledger(date, branchId),
    enabled: tab === 'book' || tab === 'close',
  });

  const { data: transfers } = useQuery({
    queryKey: ['accounts', 'transfers', branchId],
    queryFn: () => accountsApi.transfers(branchId),
    enabled: tab === 'transfers' && showTransfers,
  });

  const { data: shopDeposits } = useQuery({
    queryKey: ['accounts', 'shop-deposits', branchId, date],
    queryFn: () => accountsApi.shopDeposits(branchId, date, date),
    enabled: tab === 'close',
  });

  const { data: vaultMoves } = useQuery({
    queryKey: ['accounts', 'vault-moves', branchId, date],
    queryFn: () => cashBookApi.vaultMoves(branchId, date, date),
    enabled: tab === 'safe',
  });

  const { data: adjustments } = useQuery({
    queryKey: ['accounts', 'adjustments', branchId, date],
    queryFn: () => cashBookApi.adjustments(branchId, date, date),
    enabled: tab === 'safe',
  });

  const pos = cashPosition as CashPosition | undefined;

  useEffect(() => {
    if (pos?.openingBalance != null && !openingForm.openingBalance) {
      setOpeningForm({ openingBalance: String(Math.round(pos.openingBalance)) });
    }
  }, [pos?.openingBalance, openingForm.openingBalance]);

  // Expected drawer cash comes from the server (drawer only; the safe is separate).
  const bookClosingBalance = Number(pos?.bookClosingBalance ?? pos?.cashInHand ?? 0);

  const denominationTotal = useMemo(
    () => sumDenominations(Object.fromEntries(
      INR_DENOMINATIONS.map((d) => [d, Number(denomCounts[d]) || 0])
    )),
    [denomCounts]
  );

  const countVariance = denominationTotal - bookClosingBalance;

  useEffect(() => {
    if (pos?.isClosed && pos.denominations?.length) {
      setDenomCounts(countsFromDenominations(pos.denominations));
    }
  }, [pos?.isClosed, pos?.denominations]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const createEntry = useMutation({
    mutationFn: () =>
      accountsApi.create(branchId, {
        ...entryForm,
        category: Number(entryForm.category),
        amount: Number(entryForm.amount),
        entryDate: date,
      }),
    onSuccess: () => {
      invalidate();
      setEntryForm((f) => ({
        ...f,
        description: '',
        amount: '',
        category: '',
        userName: user?.name ?? f.userName,
      }));
    },
  });

  const setOpening = useMutation({
    mutationFn: () =>
      accountsApi.setOpeningBalance(branchId, {
        date,
        openingBalance: Number(openingForm.openingBalance),
      }),
    onSuccess: invalidate,
  });

  const closeDay = useMutation({
    mutationFn: () =>
      accountsApi.closeDay(branchId, {
        date,
        physicalCount: denominationTotal,
        denominations: denominationsFromCounts(denomCounts),
        notes: closeForm.notes,
      }),
    onSuccess: invalidate,
  });

  const createDeposit = useMutation({
    mutationFn: () =>
      accountsApi.createShopDeposit(branchId, {
        bankName: depositForm.bankName,
        amount: Number(depositForm.amount),
        reference: depositForm.reference,
        depositDate: date,
        notes: depositForm.notes,
      }),
    onSuccess: () => {
      invalidate();
      setDepositForm({ bankName: '', amount: '', reference: '', notes: '' });
    },
  });

  const createTransfer = useMutation({
    mutationFn: () =>
      accountsApi.createTransfer(branchId, {
        toBranchId: Number(transferForm.toBranchId),
        amount: Number(transferForm.amount),
        transferDate: date,
        description: transferForm.description,
      }),
    onSuccess: () => {
      invalidate();
      setTransferForm({ toBranchId: '', amount: '', description: '' });
    },
  });

  const createVaultMove = useMutation({
    mutationFn: () =>
      cashBookApi.createVaultMove(branchId, {
        movementDate: date,
        direction: vaultForm.direction,
        amount: Number(vaultForm.amount),
        description: vaultForm.description,
      }),
    onSuccess: () => {
      invalidate();
      setVaultForm((f) => ({ ...f, amount: '', description: '' }));
    },
  });

  const createAdjustment = useMutation({
    mutationFn: () =>
      cashBookApi.createAdjustment(branchId, {
        adjustmentDate: date,
        amount: (adjForm.sign === 'remove' ? -1 : 1) * Number(adjForm.amount),
        reason: adjForm.reason.trim(),
      }),
    onSuccess: () => {
      invalidate();
      setAdjForm((f) => ({ ...f, amount: '', reason: '' }));
    },
  });

  const ledgerItems = (ledger as { ledger?: Array<Record<string, unknown>> })?.ledger ?? [];
  const transferItems = (transfers as Array<Record<string, unknown>>) ?? [];
  const depositItems = (shopDeposits as Array<Record<string, unknown>>) ?? [];

  function handleEntry(e: FormEvent) {
    e.preventDefault();
    createEntry.mutate();
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'close', label: t('accounts:tabs.close') },
    { id: 'book', label: t('accounts:tabs.book') },
    { id: 'safe', label: t('accounts:tabs.safe') },
    ...(showTransfers ? [{ id: 'transfers' as const, label: t('accounts:tabs.transfers') }] : []),
  ];

  const closingDisplay = pos?.isClosed
    ? Number(pos?.closingBalance ?? 0)
    : Number(pos?.cashInHand ?? 0);

  return (
    <div>
      <PageHeader title={t('accounts:title')} subtitle={t('accounts:subtitle')} />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label={t('fields.date')}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="flex gap-2">
          {tabs.map((tabItem) => (
            <Button
              key={tabItem.id}
              type="button"
              variant={tab === tabItem.id ? 'primary' : 'secondary'}
              onClick={() => setTab(tabItem.id)}
            >
              {tabItem.label}
            </Button>
          ))}
        </div>
      </div>

      {pos?.cashOverLimit && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t('alerts.cash_over_limit', {
            cash: formatMoney(Number(pos.branchCashTotal ?? pos.cashInHand ?? 0)),
            limit: formatMoney(Number(pos.cashLimit ?? 0)),
            excess: formatMoney(Number(pos.excessCash ?? 0)),
          })}
        </div>
      )}

      {tab !== 'close' && (
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardTitle>{t('cards.opening')}</CardTitle>
          <p className="mt-2 text-xl font-semibold">{formatMoney(Number(pos?.openingBalance ?? 0))}</p>
          <p className="mt-1 text-xs text-zinc-500">{t('cash.drawer_only')}</p>
        </Card>
        <Card data-testid="counter-cash">
          <CardTitle>{t('cash.counter')}</CardTitle>
          <p className="mt-2 text-xl font-semibold">{formatMoney(Number(pos?.counterCash ?? pos?.cashInHand ?? 0))}</p>
        </Card>
        <Card data-testid="safe-cash">
          <CardTitle>{t('cash.safe')}</CardTitle>
          <p className="mt-2 text-xl font-semibold">{formatMoney(Number(pos?.safeBalance ?? 0))}</p>
          <p className="mt-1 text-xs text-zinc-500">
            {t('cash.safe_opening', { amount: formatMoney(Number(pos?.safeOpening ?? 0)) })}
          </p>
        </Card>
        <Card data-testid="branch-cash-total">
          <CardTitle>{t('cash.branch_total')}</CardTitle>
          <p className="mt-2 text-xl font-semibold">{formatMoney(Number(pos?.branchCashTotal ?? 0))}</p>
        </Card>
        <Card>
          <CardTitle>{t('cards.collections')}</CardTitle>
          <p className="mt-2 text-xl font-semibold">{formatMoney(Number(pos?.collections ?? 0))}</p>
        </Card>
        <Card>
          <CardTitle>{t('cards.entries')}</CardTitle>
          <p className="mt-2 text-sm">
            {formatMoney(Number(pos?.income ?? 0))} / {formatMoney(Number(pos?.expense ?? 0))} /{' '}
            {formatMoney(Number(pos?.pettyCash ?? 0))}
          </p>
          <p className="mt-1 text-xs text-zinc-500">{t('hints.entries')}</p>
        </Card>
        <Card>
          <CardTitle>{t('cash.other_moves')}</CardTitle>
          <p className="mt-2 text-sm tabular-nums">
            {formatSigned(Number(pos?.adjustments ?? 0))} / − {formatMoney(Number(pos?.vendorCashPayments ?? 0))}
          </p>
          <p className="mt-1 text-xs text-zinc-500">{t('cash.other_moves_hint')}</p>
        </Card>
        <Card>
          <CardTitle>{t('cards.closing_balance')}</CardTitle>
          <p className="mt-2 text-xl font-semibold">{formatMoney(closingDisplay)}</p>
          <p className="mt-1 text-xs text-zinc-500">
            {pos?.isClosed
              ? t('hints.day_closed')
              : t('hints.closing_calculated')}
          </p>
        </Card>
      </div>
      )}

      {tab === 'book' && (
        <>
          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            {canAdjust && (<Card>
              <CardTitle>{t('sections.set_opening')}</CardTitle>
              <p className="mt-1 text-sm text-zinc-500">{t('hints.opening_help')}</p>
              <div className="mt-4 grid gap-3">
                <Field label={t('fields.opening_balance')}>
                  <Input
                    type="number"
                    value={openingForm.openingBalance}
                    onChange={(e) => setOpeningForm({ openingBalance: e.target.value })}
                    placeholder={pos?.openingBalance ? String(Math.round(pos.openingBalance)) : ''}
                  />
                </Field>
                <Button
                  type="button"
                  onClick={() => setOpening.mutate()}
                  disabled={setOpening.isPending || Boolean(pos?.isClosed) || !openingForm.openingBalance}
                >
                  {t('buttons.save_opening')}
                </Button>
              </div>
            </Card>)}

            <Card>
              <CardTitle>{t('sections.add_entry')}</CardTitle>
              <p className="mt-1 text-sm text-zinc-500">{t('hints.entry_help')}</p>
              <form onSubmit={handleEntry} className="mt-4 grid gap-3 sm:grid-cols-2">
                <Field label={t('fields.recorded_by')}>
                  <Input
                    value={entryForm.userName}
                    onChange={(e) => setEntryForm((f) => ({ ...f, userName: e.target.value }))}
                    placeholder={t('placeholders.staff_name')}
                    required
                  />
                </Field>
                <Field label={t('fields.category')}>
                  <Select
                    value={entryForm.category}
                    onChange={(e) => setEntryForm((f) => ({ ...f, category: e.target.value }))}
                    required
                  >
                    <option value="">{t('placeholders.select_category')}</option>
                    <option value="1">{t('categories.income')}</option>
                    <option value="2">{t('categories.expense')}</option>
                    <option value="3">{t('categories.petty')}</option>
                    <option value="4">{t('categories.topup')}</option>
                  </Select>
                </Field>
                <Field label={t('fields.description')} className="sm:col-span-2">
                  <Input
                    value={entryForm.description}
                    onChange={(e) => setEntryForm((f) => ({ ...f, description: e.target.value }))}
                    required
                  />
                </Field>
                <Field label={t('fields.amount')}>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={entryForm.amount}
                    onChange={(e) => setEntryForm((f) => ({ ...f, amount: e.target.value }))}
                    required
                  />
                </Field>
                <div className="flex items-end">
                  <Button
                    type="submit"
                    disabled={createEntry.isPending || Boolean(pos?.isClosed) || !entryForm.category}
                  >
                    {t('buttons.save_entry')}
                  </Button>
                </div>
              </form>
            </Card>
          </div>

          {isLoading ? (
            <p className="text-sm text-zinc-500">{t('common:loading')}</p>
          ) : (
            <Card>
              <CardTitle>{t('sections.daily_ledger')}</CardTitle>
              <p className="mt-1 text-sm text-zinc-500">{t('hints.ledger_help')}</p>
              <TableCard className="mt-4 border-0 shadow-none">
                <DataTable>
                  <THead>
                    <tr>
                      <TH className="w-12">{t('ledger.sl_no')}</TH>
                      <TH>{t('ledger.date_time')}</TH>
                      <TH>{t('ledger.type')}</TH>
                      <TH>{t('ledger.description')}</TH>
                      <TH>{t('ledger.recorded_by')}</TH>
                      <TH>{t('ledger.direction')}</TH>
                      <TH>{t('ledger.amount')}</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {ledgerItems.length === 0 ? (
                      <tr>
                        <TD colSpan={7} className="text-zinc-500">
                          {t('ledger.empty')}
                        </TD>
                      </tr>
                    ) : (
                      ledgerItems.map((row, i) => (
                        <tr key={`${row.ref}-${i}`}>
                          <TD className="text-zinc-500">{i + 1}</TD>
                          <TD className="whitespace-nowrap">{formatDateTimeIN(String(row.dateTime ?? ''))}</TD>
                          <TD>{t(`ledger_types.${String(row.type)}`, { defaultValue: String(row.type) })}</TD>
                          <TD>{String(row.description)}</TD>
                          <TD>{row.recordedBy ? String(row.recordedBy) : '—'}</TD>
                          <TD>{String(row.direction)}</TD>
                          <TD>{formatMoney(Number(row.amount))}</TD>
                        </tr>
                      ))
                    )}
                  </TBody>
                </DataTable>
              </TableCard>
            </Card>
          )}
        </>
      )}

      {tab === 'close' && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
          <div className="min-w-0 space-y-5">
            <Card className="p-0" data-testid="count-drawer">
              <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('close.count_title')}</h2>
              {pos?.isClosed ? (
                <div className="px-5 pb-5">
              <div className="mt-4">
                <p className="text-sm font-medium text-emerald-800">{t('hints.day_closed')}</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
                    <p className="text-xs text-zinc-500">{t('fields.book_closing')}</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">
                      {formatMoney(Number(pos.closingBalance ?? 0))}
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
                    <p className="text-xs text-zinc-500">{t('fields.system_closing')}</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">
                      {formatMoney(Number(pos.physicalCount ?? 0))}
                    </p>
                  </div>
                  <div
                    className={`rounded-lg border px-3 py-2 ${
                      Math.abs(Number(pos.closingVariance ?? pos.variance ?? 0)) > 1
                        ? 'border-amber-200 bg-amber-50'
                        : 'border-emerald-200 bg-emerald-50'
                    }`}
                  >
                    <p className="text-xs text-zinc-500">{t('fields.variance')}</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">
                      {formatMoney(Number(pos.closingVariance ?? pos.variance ?? 0))}
                    </p>
                  </div>
                </div>
                {pos.recommendedBankDeposit ? (
                  <p className="mt-3 text-sm text-amber-800">
                    {t('alerts.recommended_deposit', {
                      amount: formatMoney(Number(pos.recommendedBankDeposit)),
                    })}
                  </p>
                ) : null}
                <div className="mt-4">
                  <DenominationCountGrid readOnlyItems={pos.denominations ?? []} />
                </div>
              </div>
                </div>
              ) : (
                <table className="mt-2 w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                      <th className="px-5 py-2.5">{t('close.note')}</th>
                      <th className="px-3 py-2.5">{t('close.count')}</th>
                      <th className="px-5 py-2.5 text-right">{t('close.amount')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {INR_DENOMINATIONS.map((d) => (
                      <tr key={d} className="border-b border-line last:border-0">
                        <td className="px-5 py-2 font-semibold">₹{d.toLocaleString('en-IN')}</td>
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            min="0"
                            step="1"
                            aria-label={`₹${d}`}
                            className="w-28"
                            value={denomCounts[d] ?? ''}
                            onChange={(e) => setDenomCounts((prev) => ({ ...prev, [d]: e.target.value }))}
                          />
                        </td>
                        <td className="px-5 py-2 text-right tabular-nums">{formatMoney(d * (Number(denomCounts[d]) || 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card className="p-0" data-testid="expenses-today">
              <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('close.expenses_title')}</h2>
              <table className="mt-2 w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                    <th className="px-5 py-2.5">{t('close.item')}</th>
                    <th className="px-3 py-2.5">{t('ledger.recorded_by')}</th>
                    <th className="px-5 py-2.5 text-right">{t('close.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerItems
                    .filter((r) => ['expense', 'petty_cash', 'petty'].includes(String(r.type)))
                    .map((r, i) => (
                      <tr key={i} className="border-b border-line last:border-0">
                        <td className="px-5 py-2.5">{String(r.description)}</td>
                        <td className="px-3 py-2.5">{r.recordedBy ? String(r.recordedBy) : '—'}</td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{formatMoney(Number(r.amount ?? 0))}</td>
                      </tr>
                    ))}
                  {!ledgerItems.some((r) => ['expense', 'petty_cash', 'petty'].includes(String(r.type))) && (
                    <tr>
                      <td colSpan={3} className="px-5 py-5 text-center text-ink-2">
                        {t('close.no_expenses')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              {!pos?.isClosed && (
                <div className="px-5 py-4">
                  <button
                    type="button"
                    onClick={() => setTab('book')}
                    className="flex min-h-10 w-full items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink"
                  >
                    + {t('close.add_expense')}
                  </button>
                </div>
              )}
            </Card>

          <Card>
            <CardTitle>{t('sections.deposit_to_bank')}</CardTitle>
            <p className="mt-1 text-sm text-zinc-500">{t('hints.deposit_help')}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label={t('fields.bank_name')}>
                <Input
                  value={depositForm.bankName}
                  onChange={(e) => setDepositForm((f) => ({ ...f, bankName: e.target.value }))}
                  placeholder={t('placeholders.bank_example')}
                />
              </Field>
              <Field label={t('fields.amount')}>
                <Input
                  type="number"
                  min="0"
                  value={depositForm.amount}
                  onChange={(e) => setDepositForm((f) => ({ ...f, amount: e.target.value }))}
                  placeholder={pos?.recommendedBankDeposit ? String(pos.recommendedBankDeposit) : ''}
                />
              </Field>
              <Field label={t('fields.reference')}>
                <Input
                  value={depositForm.reference}
                  onChange={(e) => setDepositForm((f) => ({ ...f, reference: e.target.value }))}
                />
              </Field>
              <Field label={t('fields.notes')}>
                <Input
                  value={depositForm.notes}
                  onChange={(e) => setDepositForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </Field>
              <div className="sm:col-span-2">
              <Button
                type="button"
                onClick={() => createDeposit.mutate()}
                disabled={
                  createDeposit.isPending ||
                  Boolean(pos?.isClosed) ||
                  !depositForm.bankName ||
                  !depositForm.amount
                }
              >
                {t('buttons.record_deposit')}
              </Button>
              </div>
            </div>
          </Card>
          {depositItems.length > 0 && (
            <Card>
              <CardTitle>{t('sections.deposits_today')}</CardTitle>
              <TableCard className="mt-4 border-0 shadow-none">
                <DataTable>
                  <THead>
                    <tr>
                      <TH>{t('deposits.date')}</TH>
                      <TH>{t('deposits.bank')}</TH>
                      <TH>{t('deposits.reference')}</TH>
                      <TH>{t('deposits.amount')}</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {depositItems.map((row) => (
                      <tr key={String(row.id)}>
                        <TD>{formatDateIN(String(row.depositDate))}</TD>
                        <TD>{String(row.bankName)}</TD>
                        <TD>{row.reference ? String(row.reference) : '—'}</TD>
                        <TD>{formatMoney(Number(row.amount))}</TD>
                      </tr>
                    ))}
                  </TBody>
                </DataTable>
              </TableCard>
            </Card>
          )}

          </div>

          <Card data-testid="today-summary">
            <h2 className="m-0 mb-2 text-lg font-bold text-ink">{t('close.today')}</h2>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-2">{t('cards.opening')}</dt>
                <dd className="tabular-nums">{formatMoney(Number(pos?.openingBalance ?? 0))}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-2">{t('close.received')}</dt>
                <dd className="tabular-nums text-[#1E7A44]">
                  + {formatMoney(Number(pos?.collections ?? 0) + Number(pos?.income ?? 0) + Number(pos?.topUp ?? 0) + Number(pos?.transfersIn ?? 0))}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-2">{t('close.paid_out')}</dt>
                <dd className="tabular-nums text-[#B03A2E]">
                  − {formatMoney(Number(pos?.disbursements ?? 0) + Number(pos?.expense ?? 0) + Number(pos?.pettyCash ?? 0) + Number(pos?.shopBankDeposits ?? 0) + Number(pos?.transfersOut ?? 0))}
                </dd>
              </div>
              {(Number(pos?.vaultToSafe ?? 0) > 0 || Number(pos?.vaultFromSafe ?? 0) > 0) && (
                <div className="flex justify-between">
                  <dt className="text-ink-2">{t('cash.safe_moves')}</dt>
                  <dd className="tabular-nums">
                    {formatSigned(Number(pos?.vaultFromSafe ?? 0) - Number(pos?.vaultToSafe ?? 0))}
                  </dd>
                </div>
              )}
              {Number(pos?.adjustments ?? 0) !== 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink-2">{t('cash.adjustments')}</dt>
                  <dd className="tabular-nums">{formatSigned(Number(pos?.adjustments ?? 0))}</dd>
                </div>
              )}
              {Number(pos?.vendorCashPayments ?? 0) > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink-2">{t('cash.vendor_cash')}</dt>
                  <dd className="tabular-nums text-[#B03A2E]">− {formatMoney(Number(pos?.vendorCashPayments ?? 0))}</dd>
                </div>
              )}
              {Number(pos?.bankLoanCashRepayments ?? 0) > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink-2">{t('cash.bank_loan_cash')}</dt>
                  <dd className="tabular-nums text-[#B03A2E]">− {formatMoney(Number(pos?.bankLoanCashRepayments ?? 0))}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-line pt-2">
                <dt className="text-ink-2">{t('close.expected')}</dt>
                <dd className="font-semibold tabular-nums">{formatMoney(pos?.isClosed ? Number(pos.closingBalance ?? 0) : bookClosingBalance)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-2">{t('close.counted')}</dt>
                <dd className="font-semibold tabular-nums">{formatMoney(pos?.isClosed ? Number(pos.physicalCount ?? 0) : denominationTotal)}</dd>
              </div>
            </dl>
            {(() => {
              const diff = pos?.isClosed ? Number(pos.closingVariance ?? pos.variance ?? 0) : denominationTotal > 0 ? countVariance : null;
              const ok = diff != null && Math.abs(diff) <= 1;
              return (
                <div className="mt-3 border-t border-line pt-3">
                  <div className="flex items-baseline justify-between">
                    <span className="font-bold text-ink">{t('close.difference')}</span>
                    <span className="font-display text-xl font-bold tabular-nums" data-testid="difference">
                      {diff == null ? '—' : formatMoney(diff)}
                    </span>
                  </div>
                  {diff != null && (
                    <p className={cn('mt-2 rounded-full px-3 py-1 text-xs font-bold', ok ? 'bg-[#E3F2E9] text-[#1E5E38]' : 'bg-[#FBF3DF] text-[#6B4800]')}>
                      {ok ? t('close.balanced') : diff > 0 ? t('close.extra') : t('close.short')}
                    </p>
                  )}
                </div>
              );
            })()}
            <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-sm" data-testid="safe-summary">
              <div className="flex justify-between">
                <dt className="text-ink-2">{t('cash.safe')}</dt>
                <dd className="tabular-nums">{formatMoney(Number(pos?.safeBalance ?? 0))}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-2">{t('cash.branch_total')}</dt>
                <dd className="font-semibold tabular-nums">
                  {formatMoney(
                    (pos?.isClosed ? Number(pos.physicalCount ?? 0) : bookClosingBalance) + Number(pos?.safeBalance ?? 0)
                  )}
                </dd>
              </div>
              <p className="text-xs text-ink-2">{t('cash.count_drawer_only')}</p>
            </dl>
            {pos?.isClosed ? (
              <p className="mt-3 text-sm font-semibold text-[#1E7A44]">{t('hints.day_closed')}</p>
            ) : (
              <>
                <Field label={t('fields.notes')} className="mt-3">
                  <Input value={closeForm.notes} onChange={(e) => setCloseForm({ notes: e.target.value })} />
                </Field>
                <Button
                  type="button"
                  className="mt-3 w-full bg-gold text-navy hover:bg-[#d9a93c]"
                  onClick={() => closeDay.mutate()}
                  disabled={closeDay.isPending || denominationTotal <= 0 || (Math.abs(countVariance) > 1 && !closeForm.notes.trim())}
                  data-testid="close-day"
                >
                  {t('close.close_button')}
                </Button>
                <p className="mt-2 text-xs text-ink-2">{t('close.close_hint')}</p>
                {closeDay.error && <p className="mt-2 text-sm text-red-700">{(closeDay.error as Error).message}</p>}
              </>
            )}
            {pos?.cashLimit ? (
              <p className="mt-3 text-xs text-ink-2">{t('close.limit', { limit: formatMoney(Number(pos.cashLimit)) })}</p>
            ) : null}
          </Card>
        </div>
      )}

      {tab === 'safe' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card data-testid="vault-move">
            <CardTitle>{t('cash.move_title')}</CardTitle>
            <p className="mt-1 text-sm text-zinc-500">{t('cash.move_help')}</p>
            <form
              className="mt-4 grid gap-3 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                createVaultMove.mutate();
              }}
            >
              <Field label={t('cash.direction')}>
                <Select
                  value={vaultForm.direction}
                  onChange={(e) =>
                    setVaultForm((f) => ({ ...f, direction: e.target.value as 'to_vault' | 'from_vault' }))
                  }
                >
                  <option value="to_vault">{t('cash.to_vault')}</option>
                  <option value="from_vault">{t('cash.from_vault')}</option>
                </Select>
              </Field>
              <Field label={t('fields.amount')}>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={vaultForm.amount}
                  onChange={(e) => setVaultForm((f) => ({ ...f, amount: e.target.value }))}
                  required
                />
              </Field>
              <Field label={t('fields.notes')} className="sm:col-span-2">
                <Input
                  value={vaultForm.description}
                  onChange={(e) => setVaultForm((f) => ({ ...f, description: e.target.value }))}
                />
              </Field>
              <p className="text-xs text-zinc-500 sm:col-span-2">
                {t('cash.available', {
                  drawer: formatMoney(Number(pos?.counterCash ?? pos?.cashInHand ?? 0)),
                  safe: formatMoney(Number(pos?.safeBalance ?? 0)),
                })}
              </p>
              <div className="sm:col-span-2">
                <Button
                  type="submit"
                  disabled={
                    !canMoveCash || createVaultMove.isPending || Boolean(pos?.isClosed) || !(Number(vaultForm.amount) > 0)
                  }
                >
                  {t('cash.record_move')}
                </Button>
                {createVaultMove.error && (
                  <p className="mt-2 text-sm text-red-700">{(createVaultMove.error as Error).message}</p>
                )}
              </div>
            </form>
            <TableCard className="mt-4 border-0 shadow-none">
              <DataTable>
                <THead>
                  <tr>
                    <TH>{t('ledger.date_time')}</TH>
                    <TH>{t('cash.direction')}</TH>
                    <TH>{t('fields.notes')}</TH>
                    <TH>{t('fields.amount')}</TH>
                  </tr>
                </THead>
                <TBody>
                  {(vaultMoves ?? []).length === 0 ? (
                    <tr>
                      <TD colSpan={4} className="text-zinc-500">{t('cash.no_moves')}</TD>
                    </tr>
                  ) : (
                    (vaultMoves ?? []).map((m) => (
                      <tr key={m.id}>
                        <TD className="whitespace-nowrap">{formatDateTimeIN(m.createdOn)}</TD>
                        <TD>{m.direction === 'to_vault' ? t('cash.to_vault') : t('cash.from_vault')}</TD>
                        <TD>{m.description || '—'}</TD>
                        <TD>{formatMoney(m.amount)}</TD>
                      </tr>
                    ))
                  )}
                </TBody>
              </DataTable>
            </TableCard>
          </Card>

          <Card data-testid="cash-adjustment">
            <CardTitle>{t('cash.adjust_title')}</CardTitle>
            <p className="mt-1 text-sm text-zinc-500">{t('cash.adjust_help')}</p>
            {canAdjust ? (
              <form
                className="mt-4 grid gap-3 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  createAdjustment.mutate();
                }}
              >
                <Field label={t('cash.adjust_type')}>
                  <Select
                    value={adjForm.sign}
                    onChange={(e) => setAdjForm((f) => ({ ...f, sign: e.target.value as 'add' | 'remove' }))}
                  >
                    <option value="remove">{t('cash.adjust_remove')}</option>
                    <option value="add">{t('cash.adjust_add')}</option>
                  </Select>
                </Field>
                <Field label={t('fields.amount')}>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={adjForm.amount}
                    onChange={(e) => setAdjForm((f) => ({ ...f, amount: e.target.value }))}
                    required
                  />
                </Field>
                <Field label={t('cash.reason')} className="sm:col-span-2">
                  <Input
                    value={adjForm.reason}
                    onChange={(e) => setAdjForm((f) => ({ ...f, reason: e.target.value }))}
                    placeholder={t('cash.reason_placeholder')}
                    required
                    minLength={3}
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Button
                    type="submit"
                    disabled={
                      createAdjustment.isPending ||
                      Boolean(pos?.isClosed) ||
                      !(Number(adjForm.amount) > 0) ||
                      adjForm.reason.trim().length < 3
                    }
                  >
                    {t('cash.save_adjustment')}
                  </Button>
                  {createAdjustment.error && (
                    <p className="mt-2 text-sm text-red-700">{(createAdjustment.error as Error).message}</p>
                  )}
                </div>
              </form>
            ) : (
              <p className="mt-4 text-sm text-zinc-500">{t('cash.adjust_owner_only')}</p>
            )}
            <TableCard className="mt-4 border-0 shadow-none">
              <DataTable>
                <THead>
                  <tr>
                    <TH>{t('ledger.date_time')}</TH>
                    <TH>{t('cash.reason')}</TH>
                    <TH>{t('fields.amount')}</TH>
                  </tr>
                </THead>
                <TBody>
                  {(adjustments ?? []).length === 0 ? (
                    <tr>
                      <TD colSpan={3} className="text-zinc-500">{t('cash.no_adjustments')}</TD>
                    </tr>
                  ) : (
                    (adjustments ?? []).map((a) => (
                      <tr key={a.id}>
                        <TD className="whitespace-nowrap">{formatDateTimeIN(a.createdOn)}</TD>
                        <TD>{a.reason}</TD>
                        <TD className="tabular-nums">{formatSigned(a.amount)}</TD>
                      </tr>
                    ))
                  )}
                </TBody>
              </DataTable>
            </TableCard>
          </Card>
        </div>
      )}

      {showTransfers && tab === 'transfers' && (
        <>
          <Card className="mb-6 max-w-xl">
            <CardTitle>{t('sections.inter_branch')}</CardTitle>
            <div className="mt-4 grid gap-3">
              <Field label={t('fields.to_branch')}>
                <Select
                  value={transferForm.toBranchId}
                  onChange={(e) => setTransferForm((f) => ({ ...f, toBranchId: e.target.value }))}
                >
                  <option value="">{t('placeholders.select_branch')}</option>
                  {(branches as Array<{ id: number; name: string }> | undefined)
                    ?.filter((b) => b.id !== branchId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label={t('fields.transfer_amount')}>
                <Input
                  type="number"
                  value={transferForm.amount}
                  onChange={(e) => setTransferForm((f) => ({ ...f, amount: e.target.value }))}
                />
              </Field>
              <Field label={t('fields.description')}>
                <Input
                  value={transferForm.description}
                  onChange={(e) => setTransferForm((f) => ({ ...f, description: e.target.value }))}
                />
              </Field>
              <Button type="button" onClick={() => createTransfer.mutate()} disabled={createTransfer.isPending}>
                {t('buttons.record_transfer')}
              </Button>
            </div>
          </Card>
          <TableCard>
            <DataTable>
              <THead>
                <tr>
                  <TH>{t('transfers.date')}</TH>
                  <TH>{t('transfers.from')}</TH>
                  <TH>{t('transfers.to')}</TH>
                  <TH>{t('transfers.amount')}</TH>
                  <TH>{t('transfers.dir')}</TH>
                </tr>
              </THead>
              <TBody>
                {transferItems.map((row) => (
                  <tr key={String(row.id)}>
                    <TD>{formatDateIN(String(row.transferDate))}</TD>
                    <TD>{String(row.fromBranchName)}</TD>
                    <TD>{String(row.toBranchName)}</TD>
                    <TD>{formatMoney(Number(row.amount))}</TD>
                    <TD>{String(row.direction)}</TD>
                  </tr>
                ))}
              </TBody>
            </DataTable>
          </TableCard>
        </>
      )}
    </div>
  );
}
