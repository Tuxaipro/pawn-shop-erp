import { type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Card } from '../ui/Card';

export const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

export interface SummaryLine {
  label: ReactNode;
  value: ReactNode;
  /** minus: shown as a deduction; strong: bold row with a rule above */
  tone?: 'minus' | 'strong';
  testId?: string;
}

/**
 * Right-hand summary on the counter screens: a few lines, one big total and the
 * confirm button(s) underneath (passed as children).
 */
export function CounterSummary({
  title,
  lines,
  totalLabel,
  totalValue,
  totalTone = 'navy',
  totalTestId,
  note,
  children,
  ...rest
}: {
  title: ReactNode;
  lines: SummaryLine[];
  totalLabel: ReactNode;
  totalValue: ReactNode;
  /** navy = money coming in; green = money going out to the customer; muted = nothing to settle */
  totalTone?: 'navy' | 'green' | 'muted';
  totalTestId?: string;
  note?: ReactNode;
  children?: ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title' | 'children'>) {
  return (
    <Card className="overflow-hidden p-0" {...rest}>
      <div className="px-5 pt-[18px]">
        <h2 className="m-0 text-lg font-bold text-ink">{title}</h2>
        <dl className="mt-3 space-y-2 text-sm">
          {lines.map((l, i) => (
            <div
              key={i}
              className={cn('flex items-baseline justify-between gap-4', l.tone === 'strong' && 'border-t border-line pt-2 font-semibold text-ink')}
            >
              <dt className={cn(l.tone === 'strong' ? 'text-ink' : 'text-ink-2')}>{l.label}</dt>
              <dd className="font-semibold tabular-nums text-ink" data-testid={l.testId}>
                {l.tone === 'minus' ? '− ' : ''}
                {l.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div
        className={cn(
          'mx-5 mt-4 flex items-baseline justify-between gap-4 rounded-xl px-4 py-3',
          totalTone === 'green' ? 'bg-[#E3F2E9] text-[#1E5E38]' : totalTone === 'muted' ? 'bg-page text-ink-2' : 'bg-navy text-white'
        )}
      >
        <span className="text-sm font-semibold">{totalLabel}</span>
        <span className="font-display text-2xl font-bold tabular-nums" data-testid={totalTestId}>
          {totalValue}
        </span>
      </div>
      <div className="space-y-2 px-5 pt-4 pb-5">
        {children}
        {note && <p className="m-0 text-xs text-ink-2">{note}</p>}
      </div>
    </Card>
  );
}
