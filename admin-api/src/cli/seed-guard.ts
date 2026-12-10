/**
 * Stops the demo seed from running against a live database: it creates test owner logins that
 * share a published MPIN. It runs only when NODE_ENV is not production and the database is on
 * this machine (or the dev Docker container). Set ALLOW_DEMO_SEED=yes to override, for example
 * on a separate staging database. Same rule as pawn-ts prisma/seed-guard.ts.
 */
const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'postgres', 'db']);

export function refuseOnProduction(script: string): void {
  if (process.env.ALLOW_DEMO_SEED === 'yes') return;
  let host = '';
  try {
    host = new URL(process.env.DATABASE_URL ?? '').hostname;
  } catch {
    host = '';
  }
  const reason =
    process.env.NODE_ENV === 'production'
      ? 'NODE_ENV is production'
      : !LOCAL_DB_HOSTS.has(host)
        ? `the database host "${host || 'unknown'}" is not a local database`
        : '';
  if (!reason) return;
  console.error(
    `${script} refused: ${reason}. It creates test logins and demo data that must never reach a live system.\n` +
      'Set ALLOW_DEMO_SEED=yes only for a throwaway or staging database.',
  );
  process.exit(1);
}
