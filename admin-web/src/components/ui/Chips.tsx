import { cn } from '../../lib/cn';

/** Filter chips (pill tabs) from the redesign. */
export function Chips<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, React.ReactNode][]; label?: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([k, l]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={value === k}
          onClick={() => onChange(k)}
          className={cn(
            'inline-flex min-h-10 items-center rounded-full px-3.5 text-sm font-semibold transition',
            value === k ? 'bg-navy text-white' : 'border border-line-2 bg-white text-ink hover:border-navy'
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
