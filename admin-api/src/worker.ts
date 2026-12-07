/**
 * Control plane worker: node dist/worker.js (dev: npm run worker)
 * - hourly: billing (notices, debits, retries, read-only, provisioning retries, signup reminders);
 * - 02:10 IST daily: usage snapshot from every shop.
 */
import 'dotenv/config';
import PgBoss from 'pg-boss';
import { runBillingCycle, snapshotUsage } from './billing/billing.service.js';
import { prisma } from './lib/prisma.js';

async function main() {
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schema: 'pgboss' });
  boss.on('error', (e) => console.error('[admin-worker] pg-boss', e));
  await boss.start();
  for (const q of ['billing-cycle', 'usage-snapshot']) await boss.createQueue(q);
  await boss.schedule('billing-cycle', '5 * * * *', {}, { tz: 'Asia/Kolkata' });
  await boss.schedule('usage-snapshot', '10 2 * * *', {}, { tz: 'Asia/Kolkata' });
  await boss.work('billing-cycle', async () => {
    const log = await runBillingCycle();
    if (log.length) console.log('[billing]', log.join('; '));
  });
  await boss.work('usage-snapshot', async () => snapshotUsage());
  console.log('Control plane worker started');
  const stop = async () => {
    await boss.stop({ graceful: true });
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error('[admin-worker] could not start:', e instanceof Error ? e.message : e);
  process.exit(1);
});
