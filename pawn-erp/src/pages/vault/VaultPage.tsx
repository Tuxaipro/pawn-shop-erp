import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { vaultApi, type PacketDetail, type PacketStatus, type StockCheck } from '../../api/vault';
import { PageHeader } from '../../components/PageHeader';
import { ScanInput } from '../../components/vault/ScanInput';
import { PacketStatusBadge, ReleaseBox } from '../../components/vault/VaultBits';
import { Alert } from '../../components/ui/Alert';
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Chips } from '../../components/ui/Chips';
import { Field, Input } from '../../components/ui/Input';
import { Pagination } from '../../components/ui/Pagination';
import { Stat } from '../../components/ui/Stat';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { formatDateIN, formatDateTimeIN } from '../../lib/formatDate';

const g3 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

/** Scan result: where the packet is, its history, and the locker. */
function PacketPanel({ packet, onClose, onChanged }: { packet: PacketDetail; onClose: () => void; onChanged: () => void }) {
  const { t } = useTranslation('vault');
  const { branchId } = useBranch();
  const toast = useToast();
  const [locker, setLocker] = useState(packet.lockerNo ?? '');
  const [seal, setSeal] = useState(packet.sealNo ?? '');
  const save = useMutation({
    mutationFn: () => vaultApi.update(branchId, packet.code, { lockerNo: locker.trim() || null, sealNo: seal.trim() || null }),
    onSuccess: () => {
      toast(t('packet.saved'), 'success');
      onChanged();
    },
  });
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-sm text-ink-2">{packet.code}</p>
          <h2 className="m-0 font-display text-xl font-bold">
            {t('packet.receipt', { no: packet.receiptNo })} · {packet.customerName}
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            {formatDateIN(packet.loanDate)} · {g3(packet.netWeightGold || packet.netWeightSilver)} g · ₹{packet.loanAmount.toLocaleString('en-IN')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <PacketStatusBadge status={packet.status} />
          <Button variant="ghost" size="sm" onClick={onClose} aria-label={t('packet.close')}>
            ×
          </Button>
        </div>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr]">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('packet.locker')}>
              <Input value={locker} onChange={(e) => setLocker(e.target.value)} placeholder="B-12" maxLength={60} />
            </Field>
            <Field label={t('packet.seal')}>
              <Input value={seal} onChange={(e) => setSeal(e.target.value)} maxLength={40} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="dark" disabled={save.isPending}>
              {t('packet.save')}
            </Button>
            <Link to={`/vault/labels?codes=${packet.code}`} target="_blank" className="no-underline hover:no-underline">
              <Button type="button" variant="secondary">
                {t('labels.print_one')}
              </Button>
            </Link>
            <Link to={`/loans/${packet.loanId}`} className="self-center text-sm font-semibold">
              {t('packet.open_loan')}
            </Link>
          </div>
        </form>
        <div>
          <h3 className="m-0 mb-2 text-sm font-bold text-ink-2">{t('packet.history')}</h3>
          <ol className="flex flex-col gap-1.5 text-sm">
            {packet.movements.map((m, i) => (
              <li key={i} className="flex justify-between gap-3 border-t border-row pt-1.5 first:border-0 first:pt-0">
                <span>
                  {t(`move.${m.action}`, { defaultValue: m.action })}
                  {m.lockerNo ? ` · ${m.lockerNo}` : ''}
                  {m.note ? <span className="text-ink-2"> · {m.note}</span> : null}
                </span>
                <span className="shrink-0 text-ink-2">{formatDateTimeIN(m.at)}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Card>
  );
}

function StockCheckPanel({ checkId, onClose }: { checkId: number; onClose: () => void }) {
  const { t } = useTranslation('vault');
  const { branchId } = useBranch();
  const qc = useQueryClient();
  const [locker, setLocker] = useState('');
  const [log, setLog] = useState<{ code: string; result: string; expectedLocker: string | null }[]>([]);
  const { data: check, refetch } = useQuery({ queryKey: ['vault', 'check', branchId, checkId], queryFn: () => vaultApi.getCheck(branchId, checkId) });
  const scan = useMutation({
    mutationFn: (code: string) => vaultApi.scanInCheck(branchId, checkId, code, locker),
    onSuccess: (r) => {
      setLog((l) => [r, ...l].slice(0, 50));
      void refetch();
    },
    onError: (e: Error) => setLog((l) => [{ code: '—', result: e.message, expectedLocker: null }, ...l]),
  });
  const finish = useMutation({
    mutationFn: () => vaultApi.finishCheck(branchId, checkId),
    onSuccess: () => {
      void refetch();
      void qc.invalidateQueries({ queryKey: ['vault'] });
    },
  });
  const onScan = useCallback((code: string) => scan.mutate(code), [scan]);
  if (!check) return null;
  const done = check.status === 'done';
  return (
    <Card>
      <CardTitle
        actions={
          <div className="flex gap-2">
            {!done && (
              <Button onClick={() => finish.mutate()} disabled={finish.isPending}>
                {t('check.finish')}
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              {done ? t('check.close') : t('check.later')}
            </Button>
          </div>
        }
      >
        {done ? t('check.result_title') : t('check.title')}
      </CardTitle>
      <p className="mt-1 text-sm text-ink-2">
        {done
          ? t('check.result', { found: check.found, expected: check.expected })
          : t('check.progress', { scanned: check.scanned, expected: check.expected })}
      </p>
      {!done && (
        <div className="mt-3 grid gap-3 md:grid-cols-[200px_1fr]">
          <Field label={t('check.locker')}>
            <Input value={locker} onChange={(e) => setLocker(e.target.value)} placeholder="A" />
          </Field>
          <div className="self-end">
            <ScanInput onScan={onScan} busy={scan.isPending} />
          </div>
        </div>
      )}
      {!done && log.length > 0 && (
        <ul className="mt-3 flex max-h-56 flex-col gap-1 overflow-y-auto text-sm">
          {log.map((r, i) => (
            <li key={i} className="flex justify-between gap-3 border-t border-row pt-1">
              <span className="font-mono">{r.code}</span>
              <span className={r.result === 'ok' ? 'font-semibold text-[#1E5E38]' : 'font-semibold text-alert'}>
                {t(`check.r_${r.result.split(':')[0]}`, { defaultValue: r.result, locker: r.expectedLocker ?? '—' })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {done && <CheckResult check={check} />}
    </Card>
  );
}

function CheckResult({ check }: { check: StockCheck }) {
  const { t } = useTranslation('vault');
  const block = (title: string, rows: React.ReactNode[], tone: BadgeVariant) => (
    <div className="rounded-xl bg-page p-3">
      <div className="mb-2 flex items-center justify-between text-sm font-bold">
        {title}
        <Badge variant={rows.length ? tone : 'green'}>{rows.length}</Badge>
      </div>
      {rows.length ? <ul className="flex flex-col gap-1 text-sm">{rows}</ul> : <p className="text-sm text-ink-2">{t('check.none')}</p>}
    </div>
  );
  return (
    <div className="mt-4 grid gap-3 md:grid-cols-3">
      {block(
        t('check.missing'),
        check.missing.map((m) => (
          <li key={m.code}>
            <span className="font-mono">{m.code}</span> · {t('packet.receipt', { no: m.receiptNo })} · {m.lockerNo ?? '—'}
          </li>
        )),
        'red'
      )}
      {block(
        t('check.extra'),
        check.extra.map((m) => (
          <li key={m.code}>
            <span className="font-mono">{m.code}</span> · {t(`status.${m.reason}`, { defaultValue: t('check.unknown') })}
          </li>
        )),
        'amber'
      )}
      {block(
        t('check.wrong_locker'),
        check.wrongLocker.map((m) => (
          <li key={m.code}>
            <span className="font-mono">{m.code}</span> · {m.expected} → {m.found}
          </li>
        )),
        'amber'
      )}
    </div>
  );
}

export function VaultPage() {
  const { t } = useTranslation('vault');
  const { branchId } = useBranch();
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [status, setStatus] = useState<'' | PacketStatus>('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [found, setFound] = useState<PacketDetail | null>(null);
  const [scanError, setScanError] = useState('');
  const [releasing, setReleasing] = useState<number | null>(null);
  const [checkId, setCheckId] = useState<number | null>(null);
  const canWrite = user?.role !== 'AUDITOR' && user?.role !== 'ACCOUNTANT';

  const { data: summary } = useQuery({ queryKey: ['vault', 'summary', branchId], queryFn: () => vaultApi.summary(branchId) });
  const { data: list } = useQuery({
    queryKey: ['vault', 'packets', branchId, status, q, page],
    queryFn: () => vaultApi.packets(branchId, { status: status || undefined, q: q || undefined, page }),
  });
  const { data: releases } = useQuery({ queryKey: ['vault', 'releases', branchId], queryFn: () => vaultApi.releases(branchId) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['vault'] });

  const lookup = useMutation({
    mutationFn: (code: string) => vaultApi.lookup(branchId, code),
    onSuccess: (p) => {
      setScanError('');
      setFound(p);
    },
    onError: (e: Error) => {
      setFound(null);
      setScanError(e.message);
    },
  });
  const onScan = useCallback((code: string) => lookup.mutate(code), [lookup]);
  const start = useMutation({
    mutationFn: () => vaultApi.startCheck(branchId),
    onSuccess: (c) => setCheckId(c.id),
  });

  const chips: [string, string][] = [
    ['', t('filter.all_in')],
    ['in_vault', t('status.in_vault')],
    ['release_pending', t('status.release_pending')],
    ['at_bank', t('status.at_bank')],
    ['auction_hold', t('status.auction_hold')],
    ['released', t('status.released')],
  ];
  const lastCheck = summary?.lastCheck;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        compact
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate('/vault/labels')}>
              {t('labels.print')}
            </Button>
            {canWrite && (
              <Button onClick={() => (summary?.openCheckId ? setCheckId(summary.openCheckId) : start.mutate())} disabled={start.isPending}>
                {summary?.openCheckId ? t('check.continue') : t('check.start')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('stats.gold')} value={summary?.goldPackets ?? '—'} hint={summary ? t('stats.net', { g: g3(summary.goldWeight) }) : ''} />
        <Stat label={t('stats.silver')} value={summary?.silverPackets ?? '—'} hint={summary ? t('stats.net', { g: g3(summary.silverWeight) }) : ''} />
        <Stat label={t('stats.at_bank')} value={summary?.atBank ?? '—'} hint={summary ? t('stats.batches', { count: summary.bankBatches }) : ''} />
        <Stat
          label={t('stats.last_check')}
          value={lastCheck?.finishedAt ? formatDateIN(lastCheck.finishedAt) : '—'}
          hint={lastCheck ? (lastCheck.found === lastCheck.expected ? t('stats.all_found', { count: lastCheck.expected }) : t('stats.missing', { count: lastCheck.expected - lastCheck.found })) : t('stats.never')}
          tone={lastCheck && lastCheck.found < lastCheck.expected ? 'alert' : lastCheck ? 'good' : undefined}
        />
      </div>

      {checkId != null && <StockCheckPanel checkId={checkId} onClose={() => setCheckId(null)} />}

      <Card>
        <CardTitle>{t('find.title')}</CardTitle>
        <div className="mt-3">
          <ScanInput onScan={onScan} busy={lookup.isPending} autoFocus={checkId == null} />
        </div>
        {scanError && (
          <div className="mt-3">
            <Alert>{scanError}</Alert>
          </div>
        )}
      </Card>

      {found && <PacketPanel packet={found} onClose={() => setFound(null)} onChanged={() => { void refresh(); lookup.mutate(found.code); }} />}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Chips label={t('filter.label')} value={status} onChange={(v) => { setStatus(v as typeof status); setPage(1); }} options={chips as [typeof status, string][]} />
            <div className="ml-auto w-64">
              <Input placeholder={t('filter.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label={t('filter.search')} />
            </div>
          </div>
          <TableCard>
            <DataTable>
              <THead>
                <tr>
                  <TH>{t('col.packet')}</TH>
                  <TH>{t('col.receipt')}</TH>
                  <TH>{t('col.customer')}</TH>
                  <TH className="text-right">{t('col.net')}</TH>
                  <TH>{t('col.locker')}</TH>
                  <TH>{t('col.status')}</TH>
                  <TH>{t('col.moved')}</TH>
                </tr>
              </THead>
              <TBody>
                {list?.items.length === 0 && (
                  <tr>
                    <TD colSpan={7} className="text-ink-2">
                      {t('empty')}
                    </TD>
                  </tr>
                )}
                {list?.items.map((p) => (
                  <tr key={p.id} className="cursor-pointer hover:bg-page" onClick={() => lookup.mutate(p.code)}>
                    <TD className="font-mono text-[13px]">{p.code}</TD>
                    <TD>
                      <Link to={`/loans/${p.loanId}`} onClick={(e) => e.stopPropagation()} className="font-bold">
                        {p.receiptNo}
                      </Link>
                    </TD>
                    <TD>{p.customerName}</TD>
                    <TD className="text-right tabular-nums">{g3(p.netWeightGold || p.netWeightSilver)}</TD>
                    <TD>{p.lockerNo ?? '—'}</TD>
                    <TD>
                      <PacketStatusBadge status={p.status} />
                    </TD>
                    <TD className="text-ink-2">{formatDateTimeIN(p.movedAt)}</TD>
                  </tr>
                ))}
              </TBody>
            </DataTable>
            {list && list.total > list.limit && (
              <Pagination page={page} totalPages={Math.ceil(list.total / list.limit)} total={list.total} onPageChange={setPage} />
            )}
          </TableCard>
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <CardTitle>{t('release.title')}</CardTitle>
            <p className="mt-1 text-sm text-ink-2">{t('release.hint')}</p>
            {releases?.length === 0 && <p className="mt-3 text-sm text-ink-2">{t('release.none')}</p>}
            <ul className="mt-3 flex flex-col gap-3">
              {releases?.map((r) => (
                <li key={r.id} className="rounded-xl border border-line p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[13px]">{r.code}</div>
                      <div className="text-sm font-bold">
                        {t('packet.receipt', { no: r.receiptNo })} · {r.customerName}
                      </div>
                      <div className="text-xs text-ink-2">
                        {r.approvalRequestId ? t('release.waiting_owner', { time: formatDateTimeIN(r.requestedAt) }) : t('release.waiting_scan')}
                      </div>
                    </div>
                    <Badge variant="amber">{r.lockerNo ?? '—'}</Badge>
                  </div>
                  {!r.approvalRequestId && canWrite && (
                    <div className="mt-2">
                      {releasing === r.id ? (
                        <ReleaseBox packet={r} onDone={() => { setReleasing(null); void refresh(); }} />
                      ) : (
                        <Button size="sm" variant="dark" onClick={() => setReleasing(r.id)}>
                          {t('release.start')}
                        </Button>
                      )}
                    </div>
                  )}
                  {r.approvalRequestId && (
                    <Link to="/approvals" className="mt-2 inline-block text-sm font-semibold">
                      {t('release.open_approvals')}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardTitle>{t('lockers.title')}</CardTitle>
            <ul className="mt-3 grid grid-cols-2 gap-2">
              {summary?.lockers.map((l) => (
                <li key={l.locker} className="rounded-xl bg-page p-3">
                  <div className="text-[13px] font-semibold text-ink-2">{l.locker === '—' ? t('lockers.none') : t('lockers.locker', { name: l.locker })}</div>
                  <div className="font-display text-xl font-bold">{t('lockers.packets', { count: l.count })}</div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
