import { cn } from '../../lib/cn';

/** White section card from the redesign: 1px border, 16px radius. Pages may pass their own padding. */
export function Card({ className, children, ...rest }: { className?: string; children: React.ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, 'className' | 'children'>) {
  const hasPadding = /(^|\s)p[xy]?-/.test(className ?? '');
  return (
    <div {...rest} className={cn('rounded-2xl border border-line bg-white', !hasPadding && 'px-5 py-[18px]', className)}>
      {children}
    </div>
  );
}

export function CardTitle({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  if (!actions) return <h2 className="m-0 text-lg font-bold text-ink">{children}</h2>;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="m-0 text-lg font-bold text-ink">{children}</h2>
      {actions}
    </div>
  );
}
