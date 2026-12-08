import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { approvalsApi, type ApprovalRequestItem, type ApprovalStatus } from '../../api/approvals';
import { PageHeader } from '../../components/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Pagination } from '../../components/ui/Pagination';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDateTimeIN } from '../../lib/formatDate';
import { cn } from '../../lib/cn';

const TABS: Array<ApprovalStatus | 'all'> = ['pending', 'approved', 'rejected', 'expired', 'failed', 'all'];
const variant: Record<ApprovalStatus, 'open' | 'closed' | 'renewed' | 'danger' | 'soon'> = {
  pending: 'renewed',
  processing: 'soon',
  approved: 'open',
  rejected: 'danger',
  expired: 'closed',
  failed: 'danger',
};

function DecisionCell({ r }: { r: ApprovalRequestItem }) {
  const { t } = useTranslation('approvals');
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState('');

  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'reject') => approvalsApi.decide(r.id, decision, comment.trim() || undefined),
    onSuccess: (res) => {
      if (res.status === 'approved') toast(t('approved_done'), 'success');
      else if (res.status === 'failed') toast(t('approve_failed', { error: res.error ?? '' }), 'error');
      else toast(t('rejected_done'), 'info');
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const roles = (r.approverRoles ?? []).map((x) => t(`roles.${x}`)).join(' / ');
  if (r.status !== 'pending') {
    return (
      <div className="text-xs text-zinc-500">
        {r.decidedByName && <div>{t('decided_by', { name: r.decidedByName, time: formatDateTimeIN(r.decidedAt) })}</div>}
        {r.comment && <div className="text-zinc-700">“{r.comment}”</div>}
        {r.error && <div className="text-red-600">{r.error}</div>}
      </div>
    );
  }
  if (user?.id === r.requestedBy) return <span className="text-xs text-zinc-500">{t('own_request')}</span>;
  if (!user || !(r.approverRoles ?? []).includes(user.role as never)) {
    return <span className="text-xs text-zinc-500">{t('not_your_role', { roles })}</span>;
  }
  if (rejecting) {
    return (
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!comment.trim()) return toast(t('reject_reason_required'), 'error');
          decide.mutate('reject');
        }}
      >
        <div className="w-48">
          <Input autoFocus value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('reject_reason')} maxLength={500} />
        </div>
        <Button type="submit" variant="danger" disabled={decide.isPending}>
          {t('reject')}
        </Button>
        <Button type="button" variant="plain" onClick={() => setRejecting(false)}>
          ×
        </Button>
      </form>
    );
  }
  return (
    <div className="flex gap-2">
      <Button variant="secondary" className="border-[#A23B2A] text-[#A23B2A]" onClick={() => setRejecting(true)} disabled={decide.isPending}>
        {t('reject')}
      </Button>
      <Button onClick={() => decide.mutate('approve')} disabled={decide.isPending} data-testid={`approve-${r.id}`}>
        {t('approve')}
      </Button>
    </div>
  );
}

/** Maker-checker inbox: what is waiting, and what was decided. */
export function ApprovalsPage() {
  const { t } = useTranslation('approvals');
  const [tab, setTab] = useState<ApprovalStatus | 'all'>('pending');
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ['approvals', tab, page],
    queryFn: () => approvalsApi.list({ status: tab === 'all' ? undefined : tab, page }),
    refetchInterval: 300_000, // live updates refresh it; slow poll is the fallback
  });
  const { data: count } = useQuery({ queryKey: ['approvals', 'count'], queryFn: approvalsApi.count });

  return (
    <div className="space-y-4">
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      <div className="flex flex-wrap gap-2">
        {TABS.map((x) => (
          <button
            key={x}
            type="button"
            onClick={() => {
              setTab(x);
              setPage(1);
            }}
            className={cn(
              'inline-flex min-h-10 items-center rounded-full px-3.5 text-sm font-semibold font-medium transition',
              tab === x ? 'bg-navy text-white' : 'border border-line-2 bg-white text-ink hover:border-navy'
            )}
          >
            {t(`tabs.${x}`)}
            {x === 'pending' && count?.pending != null && ` · ${count.pending}`}
          </button>
        ))}
      </div>
      <div className="space-y-3" data-testid="approval-cards">
        {isLoading && <p className="text-sm text-ink-2">…</p>}
        {!isLoading && (data?.items.length ?? 0) === 0 && (
          <div className="rounded-2xl border border-line bg-white px-5 py-8 text-center text-sm text-ink-2">{t('empty')}</div>
        )}
        {data?.items.map((r) => {
          const loanLink = r.entity === 'loan' && r.entityId ? `/loans/${r.entityId}` : null;
          return (
            <article key={r.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-white px-5 py-4" data-testid={`approval-${r.id}`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap gap-1.5">
                  {r.types.map((ty) => (
                    <Badge key={ty} variant={ty === 'interest_waiver' ? 'purple' : 'amber'}>
                      {t(`types.${ty}`)}
                    </Badge>
                  ))}
                  {r.status !== 'pending' && <Badge variant={variant[r.status]}>{t(`status.${r.status}`)}</Badge>}
                </div>
                <p className="m-0 mt-1.5 font-bold text-ink">
                  {r.summary}
                  {r.amount != null && <span className="font-semibold text-ink-2"> · ₹{r.amount.toLocaleString('en-IN')}</span>}
                </p>
                <p className="m-0 mt-0.5 text-xs text-ink-2">
                  {t('requested_by', { name: r.requestedByName ?? '—', time: formatDateTimeIN(r.requestedAt) })}
                  {r.status === 'pending' && ` · ${t('expires', { time: formatDateTimeIN(r.expiresAt) })}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {loanLink && (
                  <Link to={loanLink} className="px-2 text-sm font-semibold text-[#8A6100] hover:underline">
                    {t('view_loan')}
                  </Link>
                )}
                <DecisionCell r={r} />
              </div>
            </article>
          );
        })}
      </div>
      <p className="text-xs text-ink-2">{t('rules_hint')}</p>
      {data && data.pagination.totalPages > 1 && (
        <Pagination page={page} totalPages={data.pagination.totalPages} total={data.pagination.total} onPageChange={setPage} />
      )}
    </div>
  );
}
