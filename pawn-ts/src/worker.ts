/**
 * Background worker (separate process): node dist/worker.js   (dev: npm run worker)
 *
 * Uses pg-boss, a job queue stored in the same PostgreSQL database (schema "pgboss").
 * - every minute: send due WhatsApp messages for every active shop;
 * - 09:30 IST daily: interest-due reminders;
 * - 08:15 IST daily: at-risk (margin) scan;
 * - 02:30 IST daily: follow-up risk score for every open pledge;
 * - every 15 minutes (SaaS with a control plane): refresh each shop's plan and status.
 * Each job runs once per shop inside that shop's tenant scope.
 */
import 'dotenv/config';
import PgBoss from 'pg-boss';
import { basePrisma } from './lib/prisma.js';
import { ensureCommodityIdCache } from './lib/interest.js';
import { runWithTenant } from './lib/tenant-context.js';
import { processPendingNotifications } from './modules/notifications/notification.service.js';
import { queueInterestDueReminders, queueMarginAlerts } from './modules/notifications/daily-jobs.js';
import { refreshRiskScores } from './modules/risk/risk.service.js';
import { callControlPlane, controlPlaneConfigured } from './lib/control-plane.js';
import { applyEntitlements, type SignedEntitlements } from './lib/entitlements.js';
import { isOnPrem } from './lib/deployment.js';

const JOBS = {
  send: 'notifications-send',
  reminders: 'reminders-daily',
  atRisk: 'at-risk-daily',
  riskScores: 'risk-scores-nightly',
  entitlements: 'entitlements-sync',
} as const;

/** Pull every shop's signed plan from the control plane (backup for the push on each change). */
async function syncEntitlements() {
  if (isOnPrem() || !controlPlaneConfigured()) return;
  const tenants = await basePrisma.tenant.findMany({
    where: { status: { in: ['active', 'read_only', 'suspended'] } },
    select: { slug: true },
  });
  for (const t of tenants) {
    try {
      const file = await callControlPlane<SignedEntitlements>('GET', `/v1/erp/tenants/${t.slug}/entitlements`);
      await applyEntitlements(t.slug, file);
    } catch (e) {
      console.warn(`[worker] entitlements for ${t.slug}:`, (e as Error).message);
    }
  }
}

async function forEachShop(label: string, fn: () => Promise<unknown>) {
  const tenants = await basePrisma.tenant.findMany({
    where: { status: { in: ['active', 'read_only'] } },
    select: { id: true },
  });
  for (const t of tenants) {
    try {
      await runWithTenant(t.id, async () => {
        await ensureCommodityIdCache();
        await fn();
      });
    } catch (e) {
      console.error(`[worker] ${label} failed for shop ${t.id}:`, e);
    }
  }
}

/**
 * pg-boss uses gen_random_uuid(), built into PostgreSQL 13+. On PostgreSQL 12 or older it
 * comes from the pgcrypto extension, which needs a database superuser to install once.
 */
async function ensureDatabaseSupport() {
  const [{ server_version_num }] = await basePrisma.$queryRaw<{ server_version_num: string }[]>`
    SELECT current_setting('server_version_num') AS server_version_num`;
  const version = Number(server_version_num);
  if (version >= 130000) return;
  console.warn(
    `[worker] PostgreSQL ${Math.floor(version / 10000)} detected; PostgreSQL 16 is recommended (13 is the minimum for the worker).`
  );
  try {
    await basePrisma.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS pgcrypto');
  } catch {
    throw new Error(
      'The worker needs gen_random_uuid(). Upgrade PostgreSQL to 13+ (16 recommended), or ask a database superuser to run: CREATE EXTENSION IF NOT EXISTS pgcrypto;'
    );
  }
}

async function main() {
  await ensureDatabaseSupport();
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schema: 'pgboss' });
  boss.on('error', (e) => console.error('[worker] pg-boss', e));
  await boss.start();

  for (const name of Object.values(JOBS)) await boss.createQueue(name);
  await boss.schedule(JOBS.send, '* * * * *');
  await boss.schedule(JOBS.reminders, '30 9 * * *', {}, { tz: 'Asia/Kolkata' });
  await boss.schedule(JOBS.atRisk, '15 8 * * *', {}, { tz: 'Asia/Kolkata' });

  await boss.work(JOBS.send, async () =>
    forEachShop('send', () => processPendingNotifications())
  );
  await boss.work(JOBS.reminders, async () => forEachShop('reminders', () => queueInterestDueReminders()));
  await boss.work(JOBS.atRisk, async () => forEachShop('at-risk', () => queueMarginAlerts()));
  await boss.schedule(JOBS.riskScores, '30 2 * * *', {}, { tz: 'Asia/Kolkata' });
  await boss.work(JOBS.riskScores, async () => forEachShop('risk-scores', () => refreshRiskScores()));
  await boss.schedule(JOBS.entitlements, '*/15 * * * *');
  await boss.work(JOBS.entitlements, async () => syncEntitlements());

  console.log('Pawn ERP worker started');
  const stop = async () => {
    await boss.stop({ graceful: true });
    await basePrisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch(async (e) => {
  console.error('[worker] could not start:', e instanceof Error ? e.message : e);
  await basePrisma.$disconnect().catch(() => {});
  process.exit(1);
});
