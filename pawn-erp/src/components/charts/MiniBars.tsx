import { cn } from '../../lib/cn';

/**
 * Single-series bar chart from the redesign: muted bars, the highlighted bar in gold,
 * a value over each bar and a tooltip on hover. One series, so no legend; the card title names it.
 */
export function MiniBars({
  data,
  highlight = 'last',
  format = (v) => String(v),
  height = 128,
  label,
}: {
  data: { label: string; value: number; tooltip?: string }[];
  highlight?: 'last' | 'none';
  format?: (v: number) => string;
  height?: number;
  label: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="mt-4 flex items-end gap-2" style={{ height }} role="img" aria-label={label}>
      {data.map((d, i) => {
        const hi = highlight === 'last' && i === data.length - 1;
        return (
          <div key={i} className="group relative flex h-full flex-1 flex-col items-center justify-end gap-1" title={d.tooltip ?? `${d.label}: ${format(d.value)}`}>
            <span className="text-[11px] tabular-nums text-ink-2">{format(d.value)}</span>
            <div
              className={cn('w-full rounded-t-[4px] transition-opacity group-hover:opacity-80', hi ? 'bg-[#C9952B]' : 'bg-[#B9C2D3]')}
              style={{ height: `${Math.max(3, (d.value / max) * 78)}%` }}
            />
            <span className={cn('max-w-full truncate text-[11px]', hi ? 'font-bold text-ink' : 'text-ink-2')}>{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}
