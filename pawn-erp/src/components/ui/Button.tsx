import { ButtonHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

type Variant = 'primary' | 'secondary' | 'dark' | 'ghost' | 'danger' | 'plain';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'md' | 'sm';
}

const variants: Record<Variant, string> = {
  primary: 'bg-gold text-navy hover:bg-[#d9a838]',
  secondary: 'bg-white text-navy border-[1.5px] border-navy hover:bg-page',
  dark: 'bg-navy text-white hover:bg-navy-2',
  ghost: 'text-ink-2 hover:bg-row hover:text-navy',
  plain: 'text-ink-2 hover:text-navy disabled:text-zinc-300 !min-h-0 !px-0 font-semibold',
  danger: 'bg-white text-[#8F2D1F] border-[1.5px] border-[#8F2D1F] hover:bg-[#FBE4DF]',
};

export function Button({ variant = 'primary', size = 'md', className, children, ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-[10px] text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50',
        size === 'md' ? 'min-h-10 px-3.5' : 'min-h-8 px-2.5 text-[13px]',
        variants[variant],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
