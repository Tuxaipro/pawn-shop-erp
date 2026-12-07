import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError, isApprovalPending } from '../../api/client';
import { vaultApi, type Packet, type PacketStatus } from '../../api/vault';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { Alert } from '../ui/Alert';
import { Badge, type BadgeVariant } from '../ui/Badge';
import { ScanInput } from './ScanInput';

const STATUS_TONE: Record<PacketStatus, BadgeVariant> = {
  in_vault: 'green',
  at_bank: 'blue',
  release_pending: 'amber',
  released: 'grey',
  auction_hold: 'red',
  auctioned: 'grey',
};

export function PacketStatusBadge({ status }: { status: PacketStatus }) {
  const { t } = useTranslation('vault');
  return <Badge variant={STATUS_TONE[status]}>{t(`status.${status}`)}</Badge>;
}

/** Scan the packet of a closed loan, confirm the ID was checked, then release (or ask the owner). */
export function ReleaseBox({ packet, onDone }: { packet: Packet; onDone: () => void }) {
  const { t } = useTranslation('vault');
  const { branchId } = useBranch();
  const toast = useToast();
  const [idChecked, setIdChecked] = useState(false);
  const [error, setError] = useState('');
  const release = useMutation({
    mutationFn: (scan: string) => vaultApi.release(branchId, { scan, loanId: packet.loanId, idChecked }),
    onSuccess: (r) => {
      toast(t('release.done', { code: r.code }), 'success');
      onDone();
    },
    onError: (e) => {
      if (isApprovalPending(e)) {
        toast(t('release.sent_to_owner'), 'success');
        onDone();
        return;
      }
      setError(e instanceof ApiError ? e.message : String(e));
    },
  });
  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={idChecked} onChange={(e) => setIdChecked(e.target.checked)} />
        {packet.aadhaarLast4 ? t('release.id_checked_aadhaar', { last4: packet.aadhaarLast4 }) : t('release.id_checked')}
      </label>
      <ScanInput
        autoFocus={false}
        busy={release.isPending}
        placeholder={t('release.scan_placeholder', { code: packet.code })}
        onScan={(code) => {
          setError('');
          if (!idChecked) {
            setError(t('release.check_id_first'));
            return;
          }
          release.mutate(code);
        }}
      />
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

