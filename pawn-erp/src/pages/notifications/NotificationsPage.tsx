import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { notificationsApi, type MessageStatus, type MessageTemplate } from '../../api/notifications';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { PageHeader } from '../../components/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { formatDateTimeIN } from '../../lib/formatDate';
import { cn } from '../../lib/cn';

const STATUSES: MessageStatus[] = ['pending', 'sent', 'delivered', 'read', 'failed', 'skipped'];
const statusVariant: Record<MessageStatus, 'open' | 'closed' | 'renewed' | 'danger' | 'soon'> = {
  pending: 'renewed',
  sent: 'soon',
  delivered: 'open',
  read: 'open',
  failed: 'danger',
  skipped: 'closed',
};

function MessageLog() {
  const { t } = useTranslation('messages');
  const toast = useToast();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<MessageStatus | ''>('');
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ['notifications', status, page],
    queryFn: () => notificationsApi.list({ status: status || undefined, page }),
  });
  const { data: stats } = useQuery({ queryKey: ['notifications', 'stats'], queryFn: () => notificationsApi.stats() });
  const { branches } = useBranch();

  const retry = useMutation({
    mutationFn: (id: number) => notificationsApi.retry(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const sentThisMonth = (stats?.rows ?? []).filter((r) => ['sent', 'delivered', 'read'].includes(r.status));
  const byBranch = new Map<number | null, number>();
  for (const r of sentThisMonth) byBranch.set(r.branchId, (byBranch.get(r.branchId) ?? 0) + r.count);

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <CardTitle>{t('month_count', { month: stats?.month ?? '' })}</CardTitle>
        <div className="mt-2 flex flex-wrap gap-4 text-sm">
          {byBranch.size === 0 && <span className="text-zinc-500">0</span>}
          {[...byBranch.entries()].map(([branchId, count]) => (
            <span key={String(branchId)}>
              <span className="text-zinc-500">{branches.find((b) => b.id === branchId)?.name ?? t('no_branch')}: </span>
              <span className="font-semibold tabular-nums">{count}</span>
            </span>
          ))}
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <div className="w-48">
        <Select value={status} onChange={(e) => { setStatus(e.target.value as MessageStatus | ''); setPage(1); }}>
          <option value="">{t('all_statuses')}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>{t(`status.${s}`)}</option>
          ))}
        </Select>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-zinc-500">…</p>
      ) : (data?.items.length ?? 0) === 0 ? (
        <p className="text-sm text-zinc-500">{t('empty')}</p>
      ) : (
        <TableCard>
          <DataTable>
            <THead>
              <tr>
                <TH>{t('when')}</TH>
                <TH>{t('to')}</TH>
                <TH>{t('message')}</TH>
                <TH>{t('status_col')}</TH>
                <TH></TH>
              </tr>
            </THead>
            <TBody>
              {data!.items.map((m) => (
                <tr key={m.id}>
                  <TD className="whitespace-nowrap text-xs">{formatDateTimeIN(m.createdOn)}</TD>
                  <TD className="whitespace-nowrap">
                    {m.recipient}
                    {m.loanId && (
                      <Link to={`/loans/${m.loanId}`} className="block text-xs text-zinc-500">
                        {t('loan_link')}
                      </Link>
                    )}
                  </TD>
                  <TD className="max-w-md">
                    <span className="block truncate" title={m.body}>{m.body}</span>
                    {m.error && <span className="block text-xs text-red-700">{m.error}</span>}
                  </TD>
                  <TD>
                    <Badge variant={statusVariant[m.status]}>{t(`status.${m.status}`)}</Badge>
                  </TD>
                  <TD>
                    {(m.status === 'failed' || m.status === 'skipped') && (
                      <Button type="button" variant="ghost" onClick={() => retry.mutate(m.id)} disabled={retry.isPending}>
                        {t('retry')}
                      </Button>
                    )}
                  </TD>
                </tr>
              ))}
            </TBody>
          </DataTable>
        </TableCard>
      )}
      {data && data.pagination.totalPages > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>‹</Button>
          <span>{page} / {data.pagination.totalPages}</span>
          <Button type="button" variant="secondary" disabled={page >= data.pagination.totalPages} onClick={() => setPage((p) => p + 1)}>›</Button>
        </div>
      )}
    </div>
  );
}

function TemplateRow({ tpl }: { tpl: MessageTemplate }) {
  const { t } = useTranslation('messages');
  const toast = useToast();
  const queryClient = useQueryClient();
  const [testTo, setTestTo] = useState('');
  const update = useMutation({
    mutationFn: (data: Parameters<typeof notificationsApi.updateTemplate>[1]) => notificationsApi.updateTemplate(tpl.key, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications', 'templates'] }),
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const test = useMutation({
    mutationFn: () => notificationsApi.testTemplate(tpl.key, testTo),
    onSuccess: () => toast(t('test_sent'), 'success'),
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium text-zinc-950">{t(`templates.${tpl.key}`, tpl.key)}</p>
          <p className="text-xs text-zinc-500">
            {tpl.waTemplateName} · {(tpl.paramOrder ?? []).map((p, i) => `{{${i + 1}}} ${p}`).join(', ')}
          </p>
        </div>
        <div className="w-40">
        <Select
          className={tpl.waStatus === 'approved' ? 'text-emerald-700' : 'text-amber-700'}
          value={tpl.waStatus}
          onChange={(e) => update.mutate({ waStatus: e.target.value as MessageTemplate['waStatus'] })}
          aria-label={t('meta_status')}
        >
          {(['draft', 'submitted', 'approved', 'rejected'] as const).map((s) => (
            <option key={s} value={s}>{t(`wa_status.${s}`)}</option>
          ))}
        </Select>
        </div>
      </div>
      <p className="mt-2 text-sm text-zinc-700">{tpl.bodyEn}</p>
      <p className="mt-1 text-sm text-zinc-500">{tpl.bodyTa}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="w-48">
          <Input type="tel" placeholder={t('test_number')} value={testTo} onChange={(e) => setTestTo(e.target.value)} />
        </div>
        <Button type="button" variant="secondary" disabled={testTo.length < 10 || test.isPending} onClick={() => test.mutate()}>
          {t('test_send')}
        </Button>
      </div>
    </Card>
  );
}

function Templates() {
  const { t } = useTranslation('messages');
  const { data = [] } = useQuery({ queryKey: ['notifications', 'templates'], queryFn: notificationsApi.templates });
  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-600">{t('templates_help')}</p>
      {data.map((tpl) => (
        <TemplateRow key={tpl.key} tpl={tpl} />
      ))}
    </div>
  );
}

export function NotificationsPage() {
  const { t } = useTranslation('messages');
  const toast = useToast();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'templates' ? 'templates' : 'log';
  const process = useMutation({
    mutationFn: notificationsApi.process,
    onSuccess: (r) => {
      toast(t('processed', r), 'info');
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Button type="button" variant="secondary" onClick={() => process.mutate()} disabled={process.isPending}>
            {t('send_now')}
          </Button>
        }
      />
      <nav className="mb-6 flex gap-2">
        {(['log', 'templates'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setParams(key === 'log' ? {} : { tab: key })}
            className={cn(
              'inline-flex min-h-10 items-center rounded-full px-3.5 text-sm font-semibold font-medium',
              tab === key ? 'bg-zinc-950 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
            )}
          >
            {t(`tabs.${key}`)}
          </button>
        ))}
      </nav>
      {tab === 'log' ? <MessageLog /> : <Templates />}
    </div>
  );
}
