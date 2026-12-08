import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { bankLoansApi } from '../../api/bankLoans';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { todayInIndia } from '../../lib/todayIndia';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { cn } from '../../lib/cn';
import { Field, Input } from '../../components/ui/Input';
import { emptyPayoff, PayoffFields, payoffBody, type PayoffState } from './PayoffFields';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const dmy = (iso: string) => iso.split('-').reverse().join('-');

/** How close a bank loan is to its due date: past it, due this month, or later. */
function dueState(maturityDate: string | null, today: string): 'overdue' | 'this_month' | null {
  if (!maturityDate) return null;
  if (maturityDate < today) return 'overdue';
  return maturityDate.slice(0, 7) === today.slice(0, 7) ? 'this_month' : null;
}

/** The bank's due date, marked red when past and amber when it falls this month. */
function DueDate({ date, open }: { date: string | null; open: boolean }) {
  const { t } = useTranslation('bankLoan');
  if (!date) return <>—</>;
  const state = open ? dueState(date, todayInIndia()) : null;
  return (
    <span className={cn(state === 'overdue' && 'font-semibold text-[#B42318]', state === 'this_month' && 'font-semibold text-[#8A6100]')}>
      {dmy(date)}
      {state && <span className="block text-xs">{t(`batches.${state}`)}</span>}
    </span>
  );
}

/** Fetches the suggested payoff for the ticked pledges and shows the payoff fields. */
function BatchPayoff({
  batchId,
  depositIds,
  date,
  value,
  onChange,
}: {
  batchId: number;
  depositIds: number[];
  date: string;
  value: PayoffState;
  onChange: (v: PayoffState) => void;
}) {
  const { branchId } = useBranch();
  const ids = [...depositIds].sort((a, b) => a - b);
  const { data, isFetching } = useQuery({
    queryKey: ['bank-batch-quote', batchId, branchId, ids.join(','), date],
    queryFn: () => bankLoansApi.batchQuote(batchId, branchId, ids, date),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(date),
    placeholderData: (prev) => prev,
  });
  return <PayoffFields quote={data} loading={isFetching} value={value} onChange={onChange} />;
}

/** One bank loan covering many re-pledged customer loans; release some of them at a time. */
function BatchDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { t } = useTranslation('bankLoan');
  const { branchId } = useBranch();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['bank-batch', id, branchId], queryFn: () => bankLoansApi.batch(id, branchId) });
  const [selected, setSelected] = useState<number[]>([]);
  const [payoff, setPayoff] = useState<PayoffState>(emptyPayoff);
  const [date, setDate] = useState(todayInIndia());
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [maturity, setMaturity] = useState<string | null>(null);

  const saveMaturity = useMutation({
    mutationFn: (date: string) => bankLoansApi.setBatchMaturity(id, branchId, date),
    onSuccess: () => {
      toast(t('batches.maturity_saved'), 'success');
      setMaturity(null);
      queryClient.invalidateQueries({ queryKey: ['bank-batch'] });
      queryClient.invalidateQueries({ queryKey: ['bank-batches'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const release = useMutation({
    mutationFn: () =>
      bankLoansApi.releaseFromBatch(id, branchId, {
        depositIds: selected,
        ...payoffBody(payoff),
        releaseDate: date,
        securityPin: pin,
      }),
    onSuccess: () => {
      toast(t('batches.released'), 'success');
      setSelected([]);
      setPayoff((p) => ({ ...emptyPayoff, mode: p.mode }));
      setPin('');
      queryClient.invalidateQueries({ queryKey: ['bank-batch'] });
      queryClient.invalidateQueries({ queryKey: ['bank-batches'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  if (!data) return null;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (selected.length === 0) {
      setError(t('batches.select_some'));
      return;
    }
    release.mutate();
  };

  return (
    <Card data-testid="batch-panel">
      <div className="flex items-start justify-between gap-2">
        <h2 className="m-0 text-lg font-bold text-ink">
          {t('batches.panel_title', { name: `${data.bankName}${data.bankLoanNo ? ` ${data.bankLoanNo}` : ''}` })}
        </h2>
        <button type="button" onClick={onClose} className="text-sm text-ink-2 hover:text-ink" aria-label={t('batches.close_panel')}>
          ✕
        </button>
      </div>
      <p className="mt-1 text-sm text-ink-2">{t('batches.panel_help')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[10px] bg-page px-3 py-2 text-sm" data-testid="batch-maturity">
        <span className="text-ink-2">{t('batches.maturity')}</span>
        {maturity === null ? (
          <>
            <span className="font-semibold">
              <DueDate date={data.maturityDate} open={data.status === 'open'} />
            </span>
            {data.status === 'open' && (
              <button type="button" className="ml-auto text-sm font-semibold text-[#8A6100] underline" onClick={() => setMaturity(data.maturityDate ?? todayInIndia())}>
                {t('batches.change_maturity')}
              </button>
            )}
          </>
        ) : (
          <>
            <Input type="date" className="w-auto" value={maturity} min={data.pledgeDate} onChange={(e) => setMaturity(e.target.value)} aria-label={t('batches.maturity')} />
            <Button type="button" size="sm" disabled={!maturity || saveMaturity.isPending} onClick={() => maturity && saveMaturity.mutate(maturity)}>
              {t('batches.save_maturity')}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setMaturity(null)}>
              {t('batches.cancel')}
            </Button>
          </>
        )}
      </div>
      {data.status === 'open' && (
        <p className="m-0 mt-2 text-sm" data-testid="batch-accrued">
          {t('batches.accrued_line', {
            amount: inr(Math.round(data.accruedInterest)),
            balance: inr(data.balance),
            days: data.interestDays,
            from: data.interestFrom ? dmy(data.interestFrom) : '—',
          })}
        </p>
      )}
      <ul className="m-0 mt-3 list-none divide-y divide-line p-0 text-sm">
        {data.deposits.map((d) => (
          <li key={d.id} className="flex items-center gap-3 py-2">
            {!d.isBankSettled && data.status === 'open' ? (
              <input
                type="checkbox"
                className="h-4 w-4"
                aria-label={`#${d.invoiceNo}`}
                checked={selected.includes(d.id)}
                onChange={(e) => setSelected((s) => (e.target.checked ? [...s, d.id] : s.filter((x) => x !== d.id)))}
              />
            ) : (
              <span className="w-4" />
            )}
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{d.invoiceNo}</span> · {d.customerName}
              {d.isBankSettled && <span className="block text-xs text-ink-2">{t('batches.released_on', { date: d.closingDate, amount: inr(d.releasedAmount) })}</span>}
            </span>
            <span className="tabular-nums">{inr(d.depositAmount)}</span>
          </li>
        ))}
      </ul>
      {data.status === 'open' && (
        <form onSubmit={onSubmit} className="mt-3 space-y-3 border-t border-line pt-3">
          <div className="flex justify-between text-sm">
            <span className="text-ink-2">{t('batches.releasing')}</span>
            <span className="font-semibold">{t('batches.loans_n', { count: selected.length })}</span>
          </div>
          {selected.length > 0 && <BatchPayoff batchId={id} depositIds={selected} date={date} value={payoff} onChange={setPayoff} />}
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('batches.release_date')} required>
              <Input type="date" value={date} max={todayInIndia()} onChange={(e) => setDate(e.target.value)} required />
            </Field>
            <Field label={t('batches.pin')} required>
              <Input type="password" value={pin} onChange={(e) => setPin(e.target.value)} required />
            </Field>
          </div>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" disabled={release.isPending} className="w-full bg-gold text-navy hover:bg-[#d9a93c]">
            {t('batches.release', { count: selected.length })}
          </Button>
          <p className="text-xs text-ink-2">{t('batches.blocked_note')}</p>
        </form>
      )}
    </Card>
  );
}

export function BankBatchesPage() {
  const { t } = useTranslation('bankLoan');
  const { branchId } = useBranch();
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const [openId, setOpenId] = useState<number | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ['bank-batches', branchId, status],
    queryFn: () => bankLoansApi.batches(branchId, status),
  });

  const { data: openAll = [] } = useQuery({
    queryKey: ['bank-batches', branchId, 'open'],
    queryFn: () => bankLoansApi.batches(branchId, 'open'),
  });
  const atBanks = openAll.reduce((a, b) => a + b.balance, 0);
  const loansAtBank = openAll.reduce((a, b) => a + b.openPledges, 0);
  const banks = new Set(openAll.map((b) => b.bankName)).size;
  const accruedInterest = openAll.reduce((a, b) => a + (b.accruedInterest || 0), 0);
  const today = todayInIndia();
  const withDue = openAll.filter((b) => b.maturityDate).sort((a, b) => (a.maturityDate! < b.maturityDate! ? -1 : 1));
  const nextDue = withDue[0];
  const overdueBatches = withDue.filter((b) => b.maturityDate! < today).length;
  const kpi = (label: string, value: string, sub?: string) => (
    <Card className="px-[18px] py-4">
      <p className="text-[13px] font-semibold text-ink-2">{label}</p>
      <p className="mt-1.5 font-display text-[26px] font-bold leading-none tabular-nums text-ink">{value}</p>
      {sub && <p className="mt-2 text-xs text-ink-2">{sub}</p>}
    </Card>
  );

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3" data-testid="bank-kpis">
        {kpi(t('batches.kpi_at_banks'), inr(Math.round(atBanks)), t('batches.kpi_at_banks_sub', { loans: loansAtBank, banks }))}
        {kpi(t('batches.kpi_interest'), inr(Math.round(accruedInterest)), t('batches.kpi_interest_sub'))}
        {kpi(
          t('batches.kpi_next_due'),
          nextDue ? dmy(nextDue.maturityDate!) : '—',
          overdueBatches > 0
            ? t('batches.kpi_overdue_sub', { count: overdueBatches })
            : nextDue
              ? `${nextDue.bankName} ${nextDue.bankLoanNo}`.trim()
              : undefined
        )}
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-[18px]">
            <h2 className="m-0 text-lg font-bold text-ink">{t('batches.title')}</h2>
            <div className="flex gap-2">
              {(['open', 'closed'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  className={cn('min-h-9 rounded-full border px-3 text-sm font-semibold', status === s ? 'border-navy bg-navy text-white' : 'border-line-2 bg-white text-ink')}
                >
                  {t(`batches.${s}`)}
                </button>
              ))}
            </div>
          </div>
          {isLoading ? (
            <p className="px-5 py-4 text-sm text-ink-2">…</p>
          ) : data.length === 0 ? (
            <p className="px-5 py-6 text-sm text-ink-2">{t('batches.none')}</p>
          ) : (
            <table className="mt-2 w-full text-sm" data-testid="batches-table">
              <thead>
                <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                  <th className="px-5 py-2.5">{t('batches.batch')}</th>
                  <th className="px-3 py-2.5">{t('batches.bank')}</th>
                  <th className="px-3 py-2.5">{t('batches.date')}</th>
                  <th className="px-3 py-2.5">{t('batches.due')}</th>
                  <th className="px-3 py-2.5 text-right">{t('batches.pledges')}</th>
                  <th className="px-3 py-2.5 text-right">{t('batches.amount')}</th>
                  <th className="px-3 py-2.5 text-right">{t('batches.rate')}</th>
                  <th className="px-3 py-2.5 text-right">{t('batches.balance')}</th>
                  <th className="px-5 py-2.5 text-right">{t('batches.accrued')}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((b) => (
                  <tr key={b.id} className={cn('cursor-pointer border-b border-line last:border-0 hover:bg-page', openId === b.id && 'bg-page')} onClick={() => setOpenId(b.id)}>
                    <td className="px-5 py-2.5 font-semibold text-[#8A6100] underline">{b.bankLoanNo || `#${b.id}`}</td>
                    <td className="px-3 py-2.5">{b.bankName}</td>
                    <td className="px-3 py-2.5">{dmy(b.pledgeDate)}</td>
                    <td className="px-3 py-2.5">
                      <DueDate date={b.maturityDate} open={b.status === 'open'} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{b.openPledges} / {b.pledges}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{inr(b.amount)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{b.ratePercent ? `${b.ratePercent}%` : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{inr(b.balance)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{b.status === 'open' ? inr(Math.round(b.accruedInterest)) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        {openId ? (
          <BatchDetail id={openId} onClose={() => setOpenId(null)} />
        ) : (
          <Card>
            <p className="m-0 text-sm text-ink-2">{t('batches.pick_one')}</p>
          </Card>
        )}
      </div>
    </div>
  );
}
