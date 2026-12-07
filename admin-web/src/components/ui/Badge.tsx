import { cn } from '../../lib/cn';

/** Pill badges from the redesign. Legacy names (open/closed/…) map onto the new tones. */
const styles: Record<string, string> = {
  green: 'bg-[#E3F2E9] text-[#1E5E38]',
  amber: 'bg-[#FBF3DF] text-[#6B4800]',
  red: 'bg-[#FBE4DF] text-[#8F2D1F]',
  grey: 'bg-[#EEF1F5] text-[#3B4558]',
  blue: 'bg-[#E3EEF9] text-[#1F4E86]',
  purple: 'bg-[#EDE4F7] text-[#4B2A7A]',
  open: 'bg-[#E3F2E9] text-[#1E5E38]',
  renewed: 'bg-[#FBF3DF] text-[#6B4800]',
  danger: 'bg-[#FBE4DF] text-[#8F2D1F]',
  closed: 'bg-[#EEF1F5] text-[#3B4558]',
  soon: 'bg-[#E3EEF9] text-[#1F4E86]',
  dark: 'bg-white/10 text-[#C8D0DE]',
};

export type BadgeVariant = keyof typeof styles;

export function Badge({ variant = 'grey', children, className }: { variant?: BadgeVariant; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs leading-none font-bold', styles[variant] ?? styles.grey, className)}>
      {children}
    </span>
  );
}
