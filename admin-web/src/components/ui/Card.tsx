import { cn } from '../../lib/cn';

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn('rounded-2xl border border-line bg-white px-5 py-[18px]', className)}>{children}</section>;
}

export function CardTitle({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="m-0 text-lg font-bold text-ink">{children}</h2>
      {actions}
    </div>
  );
}
