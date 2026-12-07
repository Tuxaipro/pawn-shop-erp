import { type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Card } from '../ui/Card';

/** A numbered step on the counter screens (collect, renew, close): navy dot, title, optional action. */
export function StepCard({
  step,
  title,
  action,
  children,
  className,
  ...rest
}: {
  step: number;
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title' | 'className' | 'children'>) {
  return (
    <Card className={cn('px-5 py-[18px]', className)} {...rest}>
      <div className="flex items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-[13px] font-bold text-white">
          {step}
        </span>
        <h2 className="m-0 min-w-0 flex-1 text-lg font-bold text-ink">{title}</h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </Card>
  );
}

/** Two-column counter layout: steps on the left, sticky summary on the right (stacks on small screens). */
export function CounterGrid({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
      <div className="min-w-0 space-y-5">{children}</div>
      <div className="xl:sticky xl:top-24">{aside}</div>
    </div>
  );
}
