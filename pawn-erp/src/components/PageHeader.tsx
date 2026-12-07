import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../lib/cn';
import { Button } from './ui/Button';

interface PageHeaderProps {
  title: string;
  subtitle?: ReactNode;
  aside?: ReactNode;
  action?: { label: string; to: string };
  actions?: ReactNode;
  compact?: boolean;
}

export function PageHeader({ title, subtitle, aside, action, actions, compact }: PageHeaderProps) {

  return (
    <div className={compact ? 'mb-5' : 'mb-6'}>
      <div className={cn('flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', false)}>
        <div className="flex flex-wrap items-end gap-4 sm:gap-6">
          <div>
            <h1 className="m-0 font-display text-[26px] leading-tight font-bold text-ink">
              {title}
            </h1>
            {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
          </div>
          {aside}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        {action && (
          <Link to={action.to} className="shrink-0 no-underline hover:no-underline">
            <Button>{action.label}</Button>
          </Link>
        )}
      </div>
    </div>
  );
}
