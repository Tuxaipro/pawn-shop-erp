import { FormEvent, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { importsApi, type ImportBatch, type ImportEntity, type ImportStatus } from '../../api/imports';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Link } from 'react-router-dom';
import { useHelp } from '../../context/HelpContext';
import { settingsApi } from '../../api/settings';
import { ratesApi } from '../../api/masters';
import { upiApi } from '../../api/upi';
import { useModuleSettings } from '../../context/ModuleSettingsContext';
import { Field, Select } from '../../components/ui/Input';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { formatDateTimeIN } from '../../lib/formatDate';
import { cn } from '../../lib/cn';

const ENTITIES: ImportEntity[] = ['customers', 'loans', 'part_payments', 'bank_deposits'];
const statusVariant: Record<ImportStatus, 'open' | 'closed' | 'renewed' | 'danger' | 'soon'> = {
  staged: 'renewed',
  loading: 'soon',
  loaded: 'open',
  partly_loaded: 'danger',
  rolled_back: 'closed',
};

function Reconciliation({ summary }: { summary: Record<string, number> }) {
  const { t } = useTranslation('dataImport');
  return (
    <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {Object.entries(summary).map(([k, v]) => (
        <div key={k} className="rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-950/5">
          <dt className="text-xs text-zinc-500">{t(`recon.${k}`, k)}</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-zinc-950">{v.toLocaleString('en-IN')}</dd>
        </div>
      ))}
    </dl>
  );
}

function BatchDetail({ batch, onClose }: { batch: ImportBatch; onClose: () => void }) {
  const { t } = useTranslation('dataImport');
  const toast = useToast();
  const queryClient = useQueryClient();
  const [showAll, setShowAll] = useState(false);
  const rowStatus = showAll ? undefined : 'error';
  const { data: rows } = useQuery({
    queryKey: ['imports', batch.id, 'rows', rowStatus],
    queryFn: () => importsApi.rows(batch.id, rowStatus),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['imports'] });
  const onError = (e: Error) => toast(e.message, 'error');

  const load = useMutation({
    mutationFn: () => importsApi.load(batch.id),
    onSuccess: () => {
      toast(t('loaded'), 'success');
      refresh();
    },
    onError,
  });
  const rollback = useMutation({
    mutationFn: () => importsApi.rollback(batch.id),
    onSuccess: () => {
      toast(t('rolled_back'), 'success');
      refresh();
    },
    onError,
  });
  const discard = useMutation({
    mutationFn: () => importsApi.discard(batch.id),
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError,
  });

  const columns = rows?.items[0] ? Object.keys(rows.items[0].raw).slice(0, 6) : [];

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>
            #{batch.id} · {t(`entities.${batch.entity}`)} · {batch.fileName}
          </CardTitle>
          <p className="mt-1 text-sm text-zinc-600">
            {batch.branchName} · {t('rows_summary', { valid: batch.validRows, errors: batch.errorRows })}
          </p>
        </div>
        <Badge variant={statusVariant[batch.status]}>{t(`status.${batch.status}`)}</Badge>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {batch.status === 'staged' && batch.validRows > 0 && (
          <Button
            disabled={load.isPending}
            data-testid="import-load"
            onClick={() => window.confirm(t('load_confirm', { count: batch.validRows, branch: batch.branchName })) && load.mutate()}
          >
            {t('load', { count: batch.validRows })}
          </Button>
        )}
        {batch.errorRows > 0 && (
          <Button variant="secondary" onClick={() => importsApi.downloadErrors(batch.id).catch(onError)}>
            {t('download_errors')}
          </Button>
        )}
        {(batch.status === 'loaded' || batch.status === 'partly_loaded') && (
          <Button variant="danger" disabled={rollback.isPending} onClick={() => window.confirm(t('rollback_confirm')) && rollback.mutate()}>
            {t('rollback')}
          </Button>
        )}
        {batch.status === 'staged' && (
          <Button variant="plain" disabled={discard.isPending} onClick={() => discard.mutate()}>
            {t('discard')}
          </Button>
        )}
      </div>

      {batch.summary && (
        <div className="mt-5">
          <CardTitle>{t('reconciliation')}</CardTitle>
          <Reconciliation summary={batch.summary} />
        </div>
      )}

      <div className="mt-5 flex items-center gap-3">
        <CardTitle>{showAll ? t('all_rows') : t('errors_title')}</CardTitle>
        <button type="button" className="text-sm text-zinc-500 underline" onClick={() => setShowAll((v) => !v)}>
          {showAll ? t('errors_title') : t('all_rows')}
        </button>
      </div>
      {rows && rows.items.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">{t('no_errors')}</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="py-1 pr-3">{t('row')}</th>
                {columns.map((c) => (
                  <th key={c} className="py-1 pr-3 font-mono">
                    {c}
                  </th>
                ))}
                <th className="py-1">{t('problems')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-950/5">
              {rows?.items.map((r) => (
                <tr key={r.rowNo}>
                  <td className="py-1.5 pr-3 tabular-nums text-zinc-500">{r.rowNo}</td>
                  {columns.map((c) => (
                    <td key={c} className="max-w-40 truncate py-1.5 pr-3">
                      {r.raw[c]}
                    </td>
                  ))}
                  <td className={cn('py-1.5', r.errors.length ? 'text-red-700' : 'text-zinc-500')}>
                    {r.errors.length ? r.errors.join('; ') : t(`row_status.${r.status}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows && rows.total > rows.items.length && (
            <p className="mt-2 text-xs text-zinc-500">
              {rows.items.length} / {rows.total}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

/** Settings → Data import: upload CSV/Excel, check, load, reconcile, roll back. */
export function DataImportPage() {
  const { t } = useTranslation('dataImport');
  const toast = useToast();
  const queryClient = useQueryClient();
  const { branchId, branches } = useBranch();
  const [entity, setEntity] = useState<ImportEntity>('customers');
  const [targetBranch, setTargetBranch] = useState<number>(branchId);
  useEffect(() => setTargetBranch(branchId), [branchId]);
  const [file, setFile] = useState<File | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const { openHelp } = useHelp();
  const { data: org } = useQuery({ queryKey: ['settings', 'organization'], queryFn: settingsApi.getOrganization });
  const { data: rateToday } = useQuery({ queryKey: ['rates', 'today', branchId], queryFn: () => ratesApi.today(branchId) });
  const { hasFeature } = useModuleSettings();
  const { data: upi } = useQuery({ queryKey: ['upi', 'settings', branchId], queryFn: () => upiApi.settings(branchId), enabled: hasFeature('upi'), retry: false });

  const { data: templates } = useQuery({ queryKey: ['imports', 'templates'], queryFn: importsApi.templates });
  const { data: list } = useQuery({ queryKey: ['imports', 'list'], queryFn: () => importsApi.list() });
  const { data: batch } = useQuery({
    queryKey: ['imports', 'batch', selected],
    queryFn: () => importsApi.get(selected!),
    enabled: selected != null,
  });

  const upload = useMutation({
    mutationFn: () => importsApi.upload(entity, targetBranch, file!),
    onSuccess: (b) => {
      setSelected(b.id);
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      queryClient.invalidateQueries({ queryKey: ['imports'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const tpl = templates?.find((x) => x.entity === entity);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (file) upload.mutate();
  };

  const steps = [
    { key: 'shop', done: !!org?.companyName, to: '/settings/organization' },
    { key: 'branches', done: branches.length > 0, to: '/settings/branches' },
    { key: 'rates', done: !!rateToday?.rates.some((r) => r.ratePerGram != null), to: '/masters/rates' },
    { key: 'upi', done: branches.some((b) => (b as { upiVpa?: string | null }).upiVpa) || !!upi?.upiVpa, to: '/settings/upi' },
    { key: 'whatsapp', done: !!org?.whatsapp, to: '/settings/whatsapp' },
    { key: 'import', done: !!list?.items.some((b) => b.status === 'loaded'), to: '/settings/import' },
  ];

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
      <div className="min-w-0 space-y-5">
        <Card className="p-0">
          <div className="px-5 pt-[18px]">
            <h2 className="m-0 text-lg font-bold text-ink">{t('wizard.upload_title')}</h2>
            <p className="mt-1 max-w-3xl text-sm text-ink-2">{t('help')}</p>
          </div>
          <form onSubmit={onSubmit} className="space-y-4 px-5 pt-4">
            <div className="flex flex-wrap items-end gap-3">
              <Field label={t('entity')} className="w-64">
                <Select value={entity} onChange={(e) => setEntity(e.target.value as ImportEntity)} data-testid="import-entity">
                  {ENTITIES.map((x) => (
                    <option key={x} value={x}>
                      {t(`entities.${x}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              {branches.length > 1 && (
                <Field label={t('branch')} className="w-48">
                  <Select value={targetBranch} onChange={(e) => setTargetBranch(Number(e.target.value))}>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
            <label
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-2 bg-page px-4 py-8 text-center hover:border-navy"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) setFile(f);
              }}
            >
              <span className="font-bold text-ink">{file ? file.name : t('wizard.drop')}</span>
              <span className="text-xs text-ink-2">{t('wizard.accepted')}</span>
              <span className="mt-1 inline-flex min-h-10 items-center rounded-[10px] border border-navy bg-white px-4 text-sm font-semibold text-ink">{t('wizard.choose')}</span>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx"
                data-testid="import-file"
                className="sr-only"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" className="text-sm font-semibold text-[#8A6100] hover:underline" onClick={() => importsApi.downloadTemplate(entity).catch((e: Error) => toast(e.message, 'error'))}>
                {t('template')}
              </button>
              <Button type="submit" disabled={!file || upload.isPending} data-testid="import-check">
                {upload.isPending ? t('checking') : t('check')}
              </Button>
            </div>
            {tpl && (
              <p className="text-xs text-ink-2">
                {t('template_hint', { columns: tpl.columns.join(', '), required: tpl.required.join(', ') })}
                {entity === 'loans' && <span className="block">{t('loans_hint')}</span>}
              </p>
            )}
            {error && <Alert>{error}</Alert>}
          </form>
          {list && list.items.length > 0 && (
            <table className="mt-4 w-full text-sm">
              <thead>
                <tr className="border-y border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                  <th className="px-5 py-2.5">{t('cols.file')}</th>
                  <th className="px-3 py-2.5">{t('cols.type')}</th>
                  <th className="px-3 py-2.5 text-right">{t('cols.rows')}</th>
                  <th className="px-3 py-2.5">{t('cols.status')}</th>
                  <th className="px-5 py-2.5">{t('cols.when')}</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((b) => (
                  <tr key={b.id} className={cn('cursor-pointer border-b border-line last:border-0 hover:bg-page', selected === b.id && 'bg-page')} onClick={() => setSelected(b.id)}>
                    <td className="px-5 py-2.5 font-semibold">{b.fileName}</td>
                    <td className="px-3 py-2.5">{t(`entities.${b.entity}`)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{b.status === 'loaded' ? b.loadedRows : b.totalRows}</td>
                    <td className="px-3 py-2.5">
                      <Badge variant={b.errorRows > 0 && b.status !== 'loaded' ? 'amber' : statusVariant[b.status]}>
                        {b.errorRows > 0 && b.status !== 'loaded' ? t('wizard.need_fixing', { count: b.errorRows }) : t(`status.${b.status}`)}
                      </Badge>
                    </td>
                    <td className="px-5 py-2.5 text-ink-2">{formatDateTimeIN(b.createdOn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="px-5 py-4 text-xs text-ink-2">{t('sql_note')}</p>
        </Card>

        {batch && (
          <div>
            <h2 className="mb-2 text-lg font-bold text-ink">{t('wizard.check_title')}</h2>
            <BatchDetail batch={batch} onClose={() => setSelected(null)} />
          </div>
        )}
      </div>

      <div className="space-y-5">
        <Card data-testid="setup-steps">
          <h2 className="m-0 mb-2 text-lg font-bold text-ink">{t('wizard.steps_title')}</h2>
          <ol className="m-0 list-none space-y-2 p-0">
            {steps.map((st, i) => (
              <li key={st.key}>
                <Link to={st.to} className="flex items-center gap-3 text-sm text-ink no-underline hover:underline">
                  <span
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                      st.done ? 'bg-[#1E7A44] text-white' : st.key === 'import' ? 'bg-gold text-navy' : 'bg-page text-ink-2'
                    )}
                  >
                    {st.done ? '✓' : i + 1}
                  </span>
                  {t(`wizard.step_${st.key}`)}
                </Link>
              </li>
            ))}
          </ol>
        </Card>
        <Card>
          <h2 className="m-0 mb-1 text-lg font-bold text-ink">{t('wizard.help_title')}</h2>
          <p className="m-0 text-sm text-ink-2">{t('wizard.help_text')}</p>
          <button type="button" onClick={() => openHelp()} className="mt-3 flex min-h-10 w-full items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink">
            {t('wizard.ask_us')}
          </button>
        </Card>
      </div>
    </div>
  );
}
