/** Same rules as the API (pawn-ts src/lib/login-credentials.ts): 6 digits, not all one digit, not a straight run. */
export function mpinOk(mpin: string): boolean {
  if (!/^\d{6}$/.test(mpin)) return false;
  if (/^(\d)\1{5}$/.test(mpin)) return false;
  const d = [...mpin].map(Number);
  const steps = d.slice(1).map((x, i) => x - d[i]!);
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return false;
  return true;
}

/** A random MPIN that passes the rules, for the owner to hand to a new staff member. */
export function makeMpin(): string {
  for (;;) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const pin = String(buf[0]! % 1_000_000).padStart(6, '0');
    if (mpinOk(pin)) return pin;
  }
}
