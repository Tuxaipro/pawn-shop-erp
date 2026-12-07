import { cn } from '../../lib/cn';

/** Stat card from the redesign: label, big number (Space Grotesk), hint. */
export function Stat({ label, value, hint, tone }: { label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode; tone?: 'alert' | 'good' }) {
  return (
    <div className="flex flex-col gap-1 rounded-[14px] border border-line bg-white px-[18px] py-4">
      <div className="text-[13px] font-semibold text-ink-2">{label}</div>
      <div className={cn('font-display text-2xl font-bold tabular-nums', tone === 'alert' ? 'text-alert' : 'text-ink')}>{value}</div>
      {hint && <div className={cn('text-xs', tone === 'alert' ? 'text-alert' : tone === 'good' ? 'text-[#1E5E38]' : 'text-ink-2')}>{hint}</div>}
    </div>
  );
}
