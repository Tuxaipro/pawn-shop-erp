/** Today's date in India (YYYY-MM-DD), whatever the computer's time zone. */
export function todayInIndia(now: Date = new Date()): string {
  // India is UTC+5:30 all year (no daylight saving). Not using Intl: some Node/ICU builds
  // format 'en-CA' as MM/DD/YYYY, which broke date parsing.
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
