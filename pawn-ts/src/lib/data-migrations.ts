import { Prisma } from '@prisma/client';
import { aadhaarColumns } from './crypto.js';
import { basePrisma } from './prisma.js';
import { runWithTenant } from './tenant-context.js';

/**
 * Data steps that need application code (e.g. the encryption key), so they cannot live in
 * SQL migrations. Run by src/cli/migrate.ts after `prisma migrate deploy`. Each step is
 * idempotent: running it again does nothing.
 */
export async function runDataMigrations(log: (msg: string) => void = console.log) {
  await encryptPlainAadhaar(log);
  await upgradeMessageTemplates(log);
  await phase4(log);
  await extraMasters(log);
}

/** Every shop gets the extra ornament types (diamond / stone-set gold, silver pooja articles). */
export async function extraMasters(log: (msg: string) => void) {
  const { ensureExtraMasters } = await import('./commodity-masters.js');
  const { prisma } = await import('./prisma.js');
  const tenants = await basePrisma.tenant.findMany({ select: { id: true } });
  let created = 0;
  for (const t of tenants) await runWithTenant(t.id, async () => (created += (await ensureExtraMasters(prisma)).created));
  log(`Extra ornament types: ${created} added across ${tenants.length} shop(s).`);
}

/**
 * Phase 4, per shop: packet labels for open loans, default GST tax codes, and names of the
 * standard masters in Malayalam, Kannada, Telugu and Hindi (only where none are set).
 */
export async function phase4(log: (msg: string) => void) {
  const { backfillPackets } = await import('../modules/vault/vault.service.js');
  const { ensureTaxCodes } = await import('../modules/gst/gst.service.js');
  const { MASTER_NAMES, PURITY_NAMES } = await import('./master-translations.js');
  const { prisma } = await import('./prisma.js');

  for (const [id, names] of Object.entries(PURITY_NAMES)) {
    await basePrisma.purity.updateMany({ where: { id: Number(id), names: { equals: Prisma.DbNull } }, data: { names } });
  }
  const tenants = await basePrisma.tenant.findMany({ select: { id: true } });
  let packets = 0;
  for (const t of tenants) {
    await runWithTenant(t.id, async () => {
      for (;;) {
        const n = await backfillPackets(500);
        packets += n;
        if (n < 500) break;
      }
      await ensureTaxCodes();
      for (const model of ['commodityMainCategory', 'commoditySubCategory', 'commoditySubItem'] as const) {
        const delegate = prisma[model] as unknown as {
          findMany: (a: object) => Promise<{ id: number | bigint; nameEn: string }[]>;
          update: (a: object) => Promise<unknown>;
        };
        const rows = await delegate.findMany({ where: { names: { equals: Prisma.DbNull } }, select: { id: true, nameEn: true } });
        for (const r of rows) {
          const names = MASTER_NAMES[r.nameEn];
          if (names) await delegate.update({ where: { id: r.id }, data: { names } });
        }
      }
    });
  }
  log(`Phase 4: ${packets} packet label(s) created; tax codes and master names checked for ${tenants.length} shop(s).`);
}

/** Every shop gets the WhatsApp templates; old SMS templates are switched to WhatsApp. */
export async function upgradeMessageTemplates(log: (msg: string) => void) {
  const { ensureDefaultTemplates } = await import('../modules/notifications/notification.service.js');
  const tenants = await basePrisma.tenant.findMany({ select: { id: true } });
  for (const t of tenants) await runWithTenant(t.id, ensureDefaultTemplates);
  log(`Message templates checked for ${tenants.length} shop(s).`);
}

/** Moves plain-text Aadhaar numbers (from before encryption) into the encrypted columns. */
export async function encryptPlainAadhaar(log: (msg: string) => void) {
  let done = 0;
  for (;;) {
    const rows = await basePrisma.customer.findMany({
      where: { aadhaarNo: { not: '' } },
      select: { id: true, aadhaarNo: true },
      take: 500,
    });
    if (rows.length === 0) break;
    for (const r of rows) {
      await basePrisma.customer.update({ where: { id: r.id }, data: aadhaarColumns(r.aadhaarNo) });
    }
    done += rows.length;
  }
  if (done) log(`Encrypted ${done} Aadhaar number(s).`);
}
