import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { gstApi, type InvoiceLineInput, type TaxCode } from '../../api/gst';
import { PageHeader } from '../../components/PageHeader';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Chips } from '../../components/ui/Chips';
import { Field, Input, Select } from '../../components/ui/Input';
import { Pagination } from '../../components/ui/Pagination';
import { Stat } from '../../components/ui/Stat';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { formatDateIN, todayISOLocal } from '../../lib/formatDate';

type Tab = 'invoices' | 'new' | 'tally' | 'settings';
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const r2 = (n: number) => Math.round(n * 100) / 100;

function InvoicesTab() {
  const { t } = useTranslation('gst');
  const { branchId } = useBranch();
  const toast = useToast();
  const today = todayISOLocal();
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const [page, setPage] = useState(1);
  const [month, setMonth] = useState(today.slice(0, 7));
  const { data } = useQuery({ queryKey: ['gst', 'invoices', branchId, from, to, page], queryFn: () => gstApi.invoices(branchId, { from, to, page }) });
  const { data: r1 } = useQuery({ queryKey: ['gst', 'gstr1', branchId, month], queryFn: () => gstApi.gstr1(branchId, month) });
  const dl = (s: 'b2b' | 'b2cs' | 'hsn') => gstApi.downloadGstr1(branchId, month, s).catch((e: Error) => toast(e.message, 'error'));
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('stats.taxable')} value={inr(data?.totals.taxable ?? 0)} />
        <Stat label={t('stats.cgst_sgst')} value={inr((data?.totals.cgst ?? 0) + (data?.totals.sgst ?? 0))} />
        <Stat label={t('stats.igst')} value={inr(data?.totals.igst ?? 0)} />
        <Stat label={t('stats.invoices')} value={data?.total ?? 0} hint={t('stats.period', { from: formatDateIN(from), to: formatDateIN(to) })} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('from')}>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={t('to')}>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <TableCard>
        <DataTable>
          <THead>
            <tr>
              <TH>{t('col.no')}</TH>
              <TH>{t('col.date')}</TH>
              <TH>{t('col.buyer')}</TH>
              <TH>{t('col.type')}</TH>
              <TH className="text-right">{t('col.taxable')}</TH>
              <TH className="text-right">{t('col.tax')}</TH>
              <TH className="text-right">{t('col.total')}</TH>
              <TH>{t('col.status')}</TH>
            </tr>
          </THead>
          <TBody>
            {data?.items.length === 0 && (
              <tr>
                <TD colSpan={8} className="text-ink-2">
                  {t('empty')}
                </TD>
              </tr>
            )}
            {data?.items.map((i) => (
              <tr key={i.id}>
                <TD>
                  <Link to={`/gst/invoices/${i.id}/print`} target="_blank" className="font-bold">
                    {i.invoiceNo}
                  </Link>
                </TD>
                <TD>{formatDateIN(i.invoiceDate)}</TD>
                <TD>
                  {i.buyerName}
                  {i.buyerGstin && <div className="font-mono text-xs text-ink-2">{i.buyerGstin}</div>}
                </TD>
                <TD>{i.buyerGstin ? 'B2B' : 'B2C'} · {i.supplyType === 'intra' ? t('intra') : t('inter')}</TD>
                <TD className="text-right tabular-nums">{inr(i.taxable)}</TD>
                <TD className="text-right tabular-nums">{inr(i.tax)}</TD>
                <TD className="text-right font-semibold tabular-nums">{inr(i.total)}</TD>
                <TD>
                  <Badge variant={i.status === 'issued' ? 'green' : 'grey'}>{t(`status.${i.status}`)}</Badge>
                </TD>
              </tr>
            ))}
          </TBody>
        </DataTable>
        {data && data.total > 25 && <Pagination page={page} totalPages={Math.ceil(data.total / 25)} total={data.total} onPageChange={setPage} />}
      </TableCard>
      <Card>
        <CardTitle>{t('gstr1.title')}</CardTitle>
        <p className="mt-1 text-sm text-ink-2">{t('gstr1.hint')}</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label={t('gstr1.month')}>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </Field>
          <Button variant="secondary" onClick={() => dl('b2b')}>
            B2B ({r1?.b2b.length ?? 0})
          </Button>
          <Button variant="secondary" onClick={() => dl('b2cs')}>
            B2CS ({r1?.b2cs.length ?? 0})
          </Button>
          <Button variant="secondary" onClick={() => dl('hsn')}>
            HSN ({r1?.hsn.length ?? 0})
          </Button>
        </div>
        {r1 && (
          <p className="mt-2 text-sm text-ink-2">
            {t('gstr1.docs', { from: r1.docs.from ?? '—', to: r1.docs.to ?? '—', total: r1.docs.total, cancelled: r1.docs.cancelled })} · {t('gstr1.exempt', { amount: inr(r1.exempt) })}
          </p>
        )}
      </Card>
    </div>
  );
}

interface LineState {
  taxCodeId: number | '';
  description: string;
  qty: string;
  amount: string;
}

function NewInvoiceTab({ codes, sellerState, onCreated }: { codes: TaxCode[]; sellerState: string; onCreated: (id: number) => void }) {
  const { t } = useTranslation('gst');
  const { branchId } = useBranch();
  const [params] = useSearchParams();
  const [buyerName, setBuyerName] = useState('');
  const [buyerGstin, setBuyerGstin] = useState('');
  const [buyerAddress, setBuyerAddress] = useState('');
  const [date, setDate] = useState(todayISOLocal());
  const [inclusive, setInclusive] = useState(false);
  const [lines, setLines] = useState<LineState[]>([{ taxCodeId: '', description: '', qty: '1', amount: '' }]);
  const [link, setLink] = useState<{ loanId?: number; auctionId?: number }>({});
  const [error, setError] = useState('');
  const auctionId = Number(params.get('auction')) || 0;

  useEffect(() => {
    if (!auctionId) return;
    void gstApi.prefillAuction(branchId, auctionId).then((p) => {
      setBuyerName(p.buyerName);
      setInclusive(p.inclusive);
      setLink({ loanId: p.loanId, auctionId: p.auctionId });
      setLines(p.lines.map((l) => ({ taxCodeId: l.taxCodeId ?? '', description: l.description ?? '', qty: String(l.qty ?? 1), amount: String(l.amount || '') })));
    });
  }, [auctionId, branchId]);

  const active = codes.filter((c) => c.isActive);
  const pos = buyerGstin.trim().length >= 2 ? buyerGstin.trim().slice(0, 2) : sellerState;
  const intra = pos === sellerState;
  const preview = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    for (const l of lines) {
      const c = codes.find((x) => x.id === l.taxCodeId);
      const amt = Number(l.amount) || 0;
      const rate = c && !c.exempt ? c.ratePercent : 0;
      const base = inclusive ? r2(amt / (1 + rate / 100)) : amt;
      taxable += base;
      tax += r2((base * rate) / 100);
    }
    return { taxable: r2(taxable), tax: r2(tax), total: Math.round(taxable + tax) };
  }, [lines, codes, inclusive]);

  const create = useMutation({
    mutationFn: () =>
      gstApi.createInvoice(branchId, {
        invoiceDate: date,
        buyerName,
        buyerGstin: buyerGstin.trim() || null,
        buyerAddress,
        inclusive,
        loanId: link.loanId ?? null,
        auctionId: link.auctionId ?? null,
        lines: lines
          .filter((l) => l.taxCodeId && Number(l.amount) > 0)
          .map((l): InvoiceLineInput => ({ taxCodeId: Number(l.taxCodeId), description: l.description || undefined, qty: Number(l.qty) || 1, amount: Number(l.amount) })),
      }),
    onSuccess: (inv) => onCreated(inv.id),
    onError: (e: Error) => setError(e.message),
  });
  const set = (i: number, patch: Partial<LineState>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError('');
        create.mutate();
      }}
    >
      <Card>
        <CardTitle>{t('new.buyer')}</CardTitle>
        <div className="mt-3 grid gap-3 md:grid-cols-4">
          <Field label={t('new.buyer_name')} required className="md:col-span-2">
            <Input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} required minLength={2} maxLength={200} />
          </Field>
          <Field label={t('new.buyer_gstin')}>
            <Input value={buyerGstin} onChange={(e) => setBuyerGstin(e.target.value.toUpperCase())} maxLength={15} placeholder={t('new.gstin_optional')} className="font-mono" />
          </Field>
          <Field label={t('new.date')} required>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label={t('new.address')} className="md:col-span-4">
            <Input value={buyerAddress} onChange={(e) => setBuyerAddress(e.target.value)} maxLength={300} />
          </Field>
        </div>
        <p className="mt-2 text-sm text-ink-2">{intra ? t('new.intra_hint') : t('new.inter_hint', { state: pos })}</p>
      </Card>
      <Card>
        <CardTitle
          actions={
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={inclusive} onChange={(e) => setInclusive(e.target.checked)} />
              {t('new.inclusive')}
            </label>
          }
        >
          {t('new.lines')}
        </CardTitle>
        <div className="mt-3 flex flex-col gap-3">
          {lines.map((l, i) => (
            <div key={i} className="grid gap-3 md:grid-cols-[220px_1fr_90px_140px_auto]">
              <Field label={t('new.tax_code')} required>
                <Select value={l.taxCodeId} onChange={(e) => set(i, { taxCodeId: Number(e.target.value) || '' })} required>
                  <option value="">{t('new.choose')}</option>
                  {active.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.exempt ? t('exempt') : `${c.ratePercent}%`}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('new.description')}>
                <Input value={l.description} onChange={(e) => set(i, { description: e.target.value })} maxLength={300} />
              </Field>
              <Field label={t('new.qty')}>
                <Input inputMode="decimal" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} />
              </Field>
              <Field label={inclusive ? t('new.amount_incl') : t('new.amount')} required>
                <Input inputMode="decimal" value={l.amount} onChange={(e) => set(i, { amount: e.target.value })} required className="text-right tabular-nums" />
              </Field>
              <div className="self-end">
                {lines.length > 1 && (
                  <Button type="button" variant="ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={t('new.remove')}>
                    ×
                  </Button>
                )}
              </div>
            </div>
          ))}
          <div>
            <Button type="button" variant="secondary" size="sm" onClick={() => setLines((ls) => [...ls, { taxCodeId: '', description: '', qty: '1', amount: '' }])}>
              {t('new.add_line')}
            </Button>
          </div>
        </div>
        <dl className="mt-4 ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
          <dt className="text-ink-2">{t('col.taxable')}</dt>
          <dd className="text-right tabular-nums">{inr(preview.taxable)}</dd>
          <dt className="text-ink-2">{intra ? 'CGST + SGST' : 'IGST'}</dt>
          <dd className="text-right tabular-nums">{inr(preview.tax)}</dd>
          <dt className="font-bold">{t('col.total')}</dt>
          <dd className="text-right font-display text-lg font-bold tabular-nums">{inr(preview.total)}</dd>
        </dl>
      </Card>
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={create.isPending}>
          {t('new.issue')}
        </Button>
        <p className="self-center text-sm text-ink-2">{t('new.no_delete')}</p>
      </div>
    </form>
  );
}

function TallyTab() {
  const { t } = useTranslation('gst');
  const { branchId } = useBranch();
  const toast = useToast();
  const qc = useQueryClient();
  const today = todayISOLocal();
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const { data: ledgers } = useQuery({ queryKey: ['tally', 'ledgers', branchId], queryFn: () => gstApi.ledgers(branchId) });
  const [edit, setEdit] = useState<Record<string, { ledgerName: string; parentGroup: string }>>({});
  const preview = useQuery({ queryKey: ['tally', 'preview', branchId, from, to], queryFn: () => gstApi.tallyPreview(branchId, from, to), enabled: !!from && !!to });
  const save = useMutation({
    mutationFn: () =>
      gstApi.saveLedgers(
        branchId,
        Object.entries(edit).map(([key, v]) => ({ key, ...v }))
      ),
    onSuccess: () => {
      setEdit({});
      toast(t('tally.saved'), 'success');
      void qc.invalidateQueries({ queryKey: ['tally'] });
    },
  });
  const fail = (e: Error) => toast(e.message, 'error');
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardTitle>{t('tally.export')}</CardTitle>
        <p className="mt-1 text-sm text-ink-2">{t('tally.export_hint')}</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label={t('from')}>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t('to')}>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Button onClick={() => gstApi.downloadVouchers(branchId, from, to).catch(fail)}>{t('tally.vouchers')}</Button>
          <Button variant="secondary" onClick={() => gstApi.downloadMasters(branchId).catch(fail)}>
            {t('tally.masters')}
          </Button>
          <Button variant="secondary" onClick={() => gstApi.downloadDayBook(branchId, from, to).catch(fail)}>
            {t('tally.daybook')}
          </Button>
        </div>
        {preview.data && (
          <p className="mt-3 text-sm">
            {t('tally.count', { count: preview.data.count })}{' '}
            {Object.entries(preview.data.byType)
              .map(([k, v]) => `${k} ${v}`)
              .join(' · ')}
          </p>
        )}
        {preview.error && <p className="mt-3 text-sm font-semibold text-alert">{(preview.error as Error).message}</p>}
        <ol className="mt-3 list-decimal pl-5 text-sm text-ink-2">
          <li>{t('tally.step1')}</li>
          <li>{t('tally.step2')}</li>
          <li>{t('tally.step3')}</li>
        </ol>
      </Card>
      <TableCard>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-[18px] pb-2">
          <CardTitle>{t('tally.ledgers')}</CardTitle>
          <Button size="sm" disabled={!Object.keys(edit).length || save.isPending} onClick={() => save.mutate()}>
            {t('tally.save')}
          </Button>
        </div>
        <DataTable>
          <THead>
            <tr>
              <TH>{t('tally.used_for')}</TH>
              <TH>{t('tally.ledger')}</TH>
              <TH>{t('tally.group')}</TH>
            </tr>
          </THead>
          <TBody>
            {ledgers?.map((l) => {
              const v = edit[l.key] ?? { ledgerName: l.ledgerName, parentGroup: l.parentGroup };
              const change = (patch: Partial<typeof v>) => setEdit((e) => ({ ...e, [l.key]: { ...v, ...patch } }));
              return (
                <tr key={l.key}>
                  <TD className="font-semibold">{t(`ledger.${l.key}`)}</TD>
                  <TD>
                    <Input value={v.ledgerName} onChange={(e) => change({ ledgerName: e.target.value })} aria-label={t('tally.ledger')} />
                  </TD>
                  <TD>
                    <Input value={v.parentGroup} onChange={(e) => change({ parentGroup: e.target.value })} aria-label={t('tally.group')} />
                  </TD>
                </tr>
              );
            })}
          </TBody>
        </DataTable>
      </TableCard>
    </div>
  );
}

function SettingsTab({ onSaved }: { onSaved: () => void }) {
  const { t } = useTranslation('gst');
  const { branchId } = useBranch();
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['gst', 'settings', branchId], queryFn: () => gstApi.settings(branchId) });
  const { data: codes } = useQuery({ queryKey: ['gst', 'codes'], queryFn: gstApi.taxCodes });
  const [gstin, setGstin] = useState('');
  const [error, setError] = useState('');
  useEffect(() => setGstin(data?.branch.gstin ?? ''), [data?.branch.gstin]);
  const save = useMutation({
    mutationFn: (input: { enabled?: boolean; gstin?: string }) => gstApi.updateSettings(branchId, input),
    onSuccess: () => {
      setError('');
      toast(t('settings.saved'), 'success');
      void qc.invalidateQueries({ queryKey: ['gst'] });
      onSaved();
    },
    onError: (e: Error) => setError(e.message),
  });
  const saveCode = useMutation({
    mutationFn: (c: TaxCode) => gstApi.saveTaxCode(c),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['gst', 'codes'] }),
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const [draft, setDraft] = useState<Record<number, Partial<TaxCode>>>({});
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardTitle>{t('settings.title', { branch: data?.branch.name ?? '' })}</CardTitle>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label={t('settings.gstin')}>
            <Input value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} maxLength={15} className="w-56 font-mono" />
          </Field>
          <Button variant="dark" onClick={() => save.mutate({ gstin })} disabled={save.isPending}>
            {t('settings.save_gstin')}
          </Button>
          <label className="ml-4 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={!!data?.enabled} onChange={(e) => save.mutate({ enabled: e.target.checked })} />
            {t('settings.enabled')}
          </label>
        </div>
        {data?.branch.stateCode && (
          <p className="mt-2 text-sm text-ink-2">
            {t('settings.state', { state: data.states.find((s) => s.code === data.branch.stateCode)?.name ?? data.branch.stateCode })}
          </p>
        )}
        {error && (
          <div className="mt-3">
            <Alert>{error}</Alert>
          </div>
        )}
        <p className="mt-3 text-sm text-ink-2">{t('settings.ca_note')}</p>
      </Card>
      <TableCard>
        <div className="px-5 pt-[18px] pb-2">
          <CardTitle>{t('settings.codes')}</CardTitle>
        </div>
        <DataTable>
          <THead>
            <tr>
              <TH>{t('settings.code_name')}</TH>
              <TH>HSN / SAC</TH>
              <TH>{t('settings.rate')}</TH>
              <TH>{t('exempt')}</TH>
              <TH>{t('settings.active')}</TH>
              <TH />
            </tr>
          </THead>
          <TBody>
            {codes?.map((c) => {
              const d = { ...c, ...draft[c.id] };
              const ch = (p: Partial<TaxCode>) => setDraft((x) => ({ ...x, [c.id]: { ...x[c.id], ...p } }));
              return (
                <tr key={c.id}>
                  <TD>
                    <div className="font-semibold">{d.name}</div>
                    <div className="font-mono text-xs text-ink-2">{c.code}</div>
                  </TD>
                  <TD>
                    <Input value={d.hsnSac} onChange={(e) => ch({ hsnSac: e.target.value })} className="w-28 font-mono" aria-label="HSN / SAC" />
                  </TD>
                  <TD>
                    <Input value={String(d.ratePercent)} onChange={(e) => ch({ ratePercent: Number(e.target.value) || 0 })} disabled={d.exempt} className="w-20 text-right" aria-label={t('settings.rate')} />
                  </TD>
                  <TD>
                    <input type="checkbox" checked={d.exempt} onChange={(e) => ch({ exempt: e.target.checked })} aria-label={t('exempt')} />
                  </TD>
                  <TD>
                    <input type="checkbox" checked={d.isActive} onChange={(e) => ch({ isActive: e.target.checked })} aria-label={t('settings.active')} />
                  </TD>
                  <TD>
                    {draft[c.id] && (
                      <Button size="sm" variant="dark" onClick={() => saveCode.mutate(d, { onSuccess: () => setDraft((x) => ({ ...x, [c.id]: undefined as never })) })}>
                        {t('settings.save')}
                      </Button>
                    )}
                  </TD>
                </tr>
              );
            })}
          </TBody>
        </DataTable>
      </TableCard>
    </div>
  );
}

export function GstPage() {
  const { t } = useTranslation('gst');
  const { branchId } = useBranch();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || (params.get('auction') ? 'new' : 'invoices');
  const setTab = (x: Tab) => setParams({ tab: x }, { replace: true });
  const { data: settings, refetch } = useQuery({ queryKey: ['gst', 'settings', branchId], queryFn: () => gstApi.settings(branchId) });
  const { data: codes } = useQuery({ queryKey: ['gst', 'codes'], queryFn: gstApi.taxCodes });
  const qc = useQueryClient();
  const isOwner = user?.role === 'SUPER_ADMIN';
  const tabs: [Tab, string][] = [
    ['invoices', t('tabs.invoices')],
    ['new', t('tabs.new')],
    ['tally', t('tabs.tally')],
    ...(isOwner ? ([['settings', t('tabs.settings')]] as [Tab, string][]) : []),
  ];
  return (
    <div className="flex flex-col gap-5">
      <PageHeader compact title={t('title')} subtitle={t('subtitle')} />
      <Chips label={t('title')} value={tab} onChange={setTab} options={tabs} />
      {settings && !settings.enabled && tab !== 'tally' && tab !== 'settings' && (
        <Alert variant="info">
          {t('off')} {isOwner && <button type="button" className="font-bold underline" onClick={() => setTab('settings')}>{t('turn_on')}</button>}
        </Alert>
      )}
      {tab === 'invoices' && <InvoicesTab />}
      {tab === 'new' && settings?.enabled && codes && (
        <NewInvoiceTab
          codes={codes}
          sellerState={settings.branch.stateCode}
          onCreated={(id) => {
            void qc.invalidateQueries({ queryKey: ['gst', 'invoices'] });
            window.open(`/gst/invoices/${id}/print`, '_blank');
            setTab('invoices');
          }}
        />
      )}
      {tab === 'tally' && <TallyTab />}
      {tab === 'settings' && isOwner && <SettingsTab onSaved={() => void refetch()} />}
    </div>
  );
}
