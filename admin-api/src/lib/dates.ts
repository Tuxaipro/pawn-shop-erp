/** Calendar dates for billing, in India time, as UTC-midnight Date values (for @db.Date). */
export function todayIST(now = new Date()): Date {
  // India is UTC+5:30 all year (no daylight saving). Not using Intl: some Node/ICU builds
  // format 'en-CA' as MM/DD/YYYY, which broke date parsing.
  const s = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  return new Date(`${s}T00:00:00Z`);
}

export function addDays(d: Date, days: number): Date {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + days);
  return x;
}

/** Same day next month/year; the 31st becomes the month's last day. */
export function addMonths(d: Date, months: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last)));
}

export function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}
