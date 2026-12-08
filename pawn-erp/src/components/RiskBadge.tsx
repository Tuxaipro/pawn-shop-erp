import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { RiskLevel, RiskReason } from '../api/loans';
import { Badge, type BadgeVariant } from './ui/Badge';
import { formatDateIN } from '../lib/formatDate';

const TONE: Record<RiskLevel, BadgeVariant> = { low: 'green', medium: 'amber', high: 'red' };

/** One line per reason, e.g. "45 days past renew-by date". */
export function riskReasonText(t: TFunction, r: RiskReason) {
  return t(`risk.reason_${r.key}`, { days: r.days, percent: r.percent, count: r.count, total: r.total });
}

/** "High · 72" pill; nothing when the loan has not been scored yet. */
export function RiskBadge({ score, level, reasons }: { score?: number | null; level?: RiskLevel | null; reasons?: RiskReason[] }) {
  const { t } = useTranslation('common');
  if (score == null || !level) return null;
  const title = reasons?.length ? reasons.map((r) => `${riskReasonText(t, r)} (+${r.points})`).join('\n') : t('risk.no_concerns');
  return (
    <span title={title} data-testid="risk-badge">
      <Badge variant={TONE[level]}>
        {t(`risk.level_${level}`)} · {score}
      </Badge>
    </span>
  );
}

/** Score card for the loan page: the level, the score and every reason with its points. */
export function RiskPanel({ score, level, reasons, scoredOn }: { score: number | null; level: RiskLevel | null; reasons: RiskReason[]; scoredOn: string | null }) {
  const { t } = useTranslation('common');
  if (score == null || !level) return null;
  return (
    <div className="rounded-xl border border-line bg-white p-4" data-testid="risk-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-sm font-bold text-ink">{t('risk.title')}</h3>
        <RiskBadge score={score} level={level} reasons={reasons} />
      </div>
      {reasons.length === 0 ? (
        <p className="mt-2 text-sm text-ink-2">{t('risk.no_concerns')}</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm text-ink">
          {reasons.map((r) => (
            <li key={r.key} className="flex justify-between gap-3">
              <span>{riskReasonText(t, r)}</span>
              <span className="tabular-nums text-ink-2">+{r.points}</span>
            </li>
          ))}
        </ul>
      )}
      {scoredOn && <p className="mt-2 text-xs text-ink-2">{t('risk.scored_on', { date: formatDateIN(scoredOn) })}</p>}
    </div>
  );
}
