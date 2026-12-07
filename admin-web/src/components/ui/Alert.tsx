export function Alert({ variant = 'error', children }: { variant?: 'error' | 'info'; children: React.ReactNode }) {
  const styles = variant === 'error' ? 'bg-[#FBE4DF] text-[#8F2D1F] border-[#F2C7BD]' : 'bg-[#E3EEF9] text-[#1F4E86] border-[#C9DCF0]';
  return <div role={variant === 'error' ? 'alert' : 'status'} className={`rounded-[10px] border px-4 py-3 text-sm ${styles}`}>{children}</div>;
}
