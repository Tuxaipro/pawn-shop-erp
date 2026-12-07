import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { vaultApi } from '../../api/vault';
import { useBranch } from '../../context/BranchContext';
import { formatDateIN } from '../../lib/formatDate';

/**
 * 50 × 25 mm thermal labels: QR (packet code only), receipt no., net weight and date.
 * Print from the browser; set the label printer's paper to 50 × 25 mm. No driver needed.
 */
export function LabelsPrintPage() {
  const { t } = useTranslation('vault');
  const { branchId } = useBranch();
  const [params] = useSearchParams();
  const codes = params.get('codes')?.split(',').filter(Boolean);
  const loanIds = params.get('loanIds')?.split(',').map(Number).filter((n) => n > 0);
  const { data, isLoading, error } = useQuery({
    queryKey: ['vault', 'labels', branchId, codes, loanIds],
    queryFn: () => vaultApi.labels(branchId, { codes, loanIds }),
  });

  return (
    <div className="min-h-screen bg-page p-4 print:bg-white print:p-0">
      <style>{`
        @page { size: 50mm 25mm; margin: 0; }
        @media print { .label { break-after: page; } }
      `}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white px-5 py-4">
        <div className="mr-auto">
          <h1 className="m-0 font-display text-xl font-bold">{t('labels.title')}</h1>
          <p className="text-sm text-ink-2">{t('labels.hint', { count: data?.length ?? 0 })}</p>
        </div>
        <Link to="/vault" className="text-sm font-semibold">
          {t('labels.back')}
        </Link>
        <button type="button" onClick={() => window.print()} className="min-h-11 rounded-[10px] bg-gold px-4 text-sm font-bold text-navy">
          {t('labels.print_now')}
        </button>
      </div>
      {isLoading && <p className="text-sm">…</p>}
      {error && <p className="text-sm font-semibold text-alert">{(error as Error).message}</p>}
      <div className="flex flex-wrap gap-3 print:block">
        {data?.map((l) => (
          <div
            key={l.code}
            className="label flex items-center gap-[2mm] overflow-hidden bg-white p-[1.5mm] text-black ring-1 ring-line print:ring-0"
            style={{ width: '50mm', height: '25mm', boxSizing: 'border-box' }}
          >
            <QRCodeSVG value={l.code} size={80} level="M" style={{ width: '21mm', height: '21mm', flexShrink: 0 }} />
            <div className="flex min-w-0 flex-col leading-tight" style={{ fontSize: '2.6mm' }}>
              <span className="font-bold" style={{ fontSize: '3.6mm' }}>
                #{l.receiptNo}
              </span>
              <span>
                {l.netWeight.toFixed(3)} g {l.metal === 'silver' ? 'Ag' : 'Au'}
              </span>
              <span>{formatDateIN(l.loanDate)}</span>
              {l.lockerNo && <span>L: {l.lockerNo}</span>}
              <span className="truncate font-mono" style={{ fontSize: '2.1mm' }}>
                {l.code}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
