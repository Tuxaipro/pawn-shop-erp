import { Children, cloneElement, isValidElement, useId, type InputHTMLAttributes, type ReactElement, type SelectHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const fieldClass =
  'block w-full min-h-10 rounded-[10px] border border-line-2 bg-white px-3 py-2 text-sm text-ink placeholder:text-[#6B7589] focus:border-navy focus:outline-none focus:ring-2 focus:ring-gold/60 disabled:bg-page disabled:text-ink-2';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(fieldClass, className)} {...props} />;
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(fieldClass, 'min-h-[80px] resize-y', className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(fieldClass, className)} {...props}>
      {children}
    </select>
  );
}

export function Label({ className, children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label className={cn('block text-[13px] font-semibold text-ink-2', className)} {...props}>
      {children}
    </label>
  );
}

/** Uniform required-field asterisk — use via Field `required` or RequiredLabel */
export function RequiredMark() {
  return (
    <span className="font-bold text-alert" aria-hidden="true">
      {' '}
      *
    </span>
  );
}

export function RequiredLabel({
  children,
  required,
}: {
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <>
      {children}
      {required && <RequiredMark />}
    </>
  );
}

export function Field({
  label,
  children,
  className,
  required,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  required?: boolean;
}) {
  // Link the label to a single form control so screen readers announce it.
  const autoId = useId();
  const only = Children.count(children) === 1 && isValidElement(children) ? (children as ReactElement<{ id?: string }>) : null;
  const isControl = only && typeof only.type !== 'string' ? true : only ? ['input', 'select', 'textarea'].includes(only.type as string) : false;
  const id = only?.props.id ?? autoId;
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={isControl ? id : undefined}>
        <RequiredLabel required={required}>{label}</RequiredLabel>
      </Label>
      {isControl && only && !only.props.id ? cloneElement(only, { id }) : children}
    </div>
  );
}
