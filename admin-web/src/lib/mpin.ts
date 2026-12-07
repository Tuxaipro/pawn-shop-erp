/** Same rules as admin-api: exactly 6 digits, not all the same, not a straight sequence. */
export function mpinProblem(m: string): string | null {
  if (!/^\d{6}$/.test(m)) return 'MPIN must be exactly 6 digits';
  if (/^(\d)\1{5}$/.test(m)) return 'MPIN cannot be the same digit six times';
  const d = [...m].map(Number);
  const steps = d.slice(1).map((v, i) => v - d[i]);
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return 'MPIN cannot be a straight sequence like 123456';
  return null;
}

export function generateMpin(): string {
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const m = String(buf[0] % 1_000_000).padStart(6, '0');
    if (!mpinProblem(m)) return m;
  }
}

/** Keep digits only, at most `max`. */
export const digits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);
