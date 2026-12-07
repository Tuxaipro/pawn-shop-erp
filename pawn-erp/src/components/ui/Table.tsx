import { cn } from '../../lib/cn';
import { RequiredLabel } from './Input';

export function TableCard({
  children,
  className,
  ...props
}: { children: React.ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('overflow-x-auto rounded-2xl border border-line bg-white', className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function DataTable({ children }: { children: React.ReactNode }) {
  return <table className="min-w-full border-collapse text-left text-sm">{children}</table>;
}

export function THead({ children }: { children: React.ReactNode }) {
  return <thead className="text-ink-2">{children}</thead>;
}

export function TH({
  children,
  className,
  required,
}: {
  children?: React.ReactNode;
  className?: string;
  required?: boolean;
}) {
  return (
    <th className={cn('px-3 py-2.5 text-xs font-bold uppercase tracking-[.04em] first:pl-5 last:pr-5', className)}>
      <RequiredLabel required={required}>{children}</RequiredLabel>
    </th>
  );
}

export function TBody({ children }: { children: React.ReactNode }) {
  return <tbody className="[&>tr]:border-t [&>tr]:border-row">{children}</tbody>;
}

export function TD({
  children,
  className,
  colSpan,
}: {
  children: React.ReactNode;
  className?: string;
  colSpan?: number;
}) {
  return (
    <td colSpan={colSpan} className={cn('px-3 py-[11px] align-middle text-ink first:pl-5 last:pr-5', className)}>
      {children}
    </td>
  );
}
