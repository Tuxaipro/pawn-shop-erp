import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { LoanDetail } from '../../api/loans';
import { useModuleSettings } from '../../context/ModuleSettingsContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { PacketStatusBadge, ReleaseBox } from './VaultBits';

/** The loan's sealed packet: code, locker, label, and the release scan once the loan is closed. */
export function LoanPacketCard({ loan }: { loan: LoanDetail }) {
  const { t } = useTranslation('vault');
  const { hasFeature } = useModuleSettings();
  const qc = useQueryClient();
  const [releasing, setReleasing] = useState(false);
  const p = loan.packet!;
  if (!hasFeature('vault')) return null;
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <div className="text-[13px] font-semibold text-ink-2">{t('packet.title')}</div>
          <div className="font-mono text-base font-bold">{p.code}</div>
          <div className="text-sm text-ink-2">
            {t('packet.locker')}: {p.lockerNo ?? '—'}
            {p.sealNo ? ` · ${t('packet.seal')}: ${p.sealNo}` : ''}
          </div>
        </div>
        <PacketStatusBadge status={p.status} />
        <Link to={`/vault/labels?codes=${p.code}`} target="_blank" className="no-underline hover:no-underline">
          <Button variant="secondary" size="sm">
            {t('labels.print_one')}
          </Button>
        </Link>
        {p.status === 'release_pending' && !releasing && (
          <Button size="sm" onClick={() => setReleasing(true)}>
            {t('release.start')}
          </Button>
        )}
      </div>
      {releasing && (
        <div className="mt-4 border-t border-row pt-4">
          <ReleaseBox
            packet={{
              id: 0,
              code: p.code,
              status: p.status,
              lockerNo: p.lockerNo,
              sealNo: p.sealNo,
              sealedWeight: null,
              lastScannedAt: null,
              movedAt: '',
              loanId: loan.id,
              receiptNo: loan.invoiceNo,
              loanDate: loan.loanDate,
              loanAmount: loan.loanAmount,
              netWeightGold: 0,
              netWeightSilver: 0,
              loanClosed: true,
              customerName: '',
              aadhaarLast4: null,
            }}
            onDone={() => {
              setReleasing(false);
              void qc.invalidateQueries({ queryKey: ['loans'] });
            }}
          />
        </div>
      )}
    </Card>
  );
}
