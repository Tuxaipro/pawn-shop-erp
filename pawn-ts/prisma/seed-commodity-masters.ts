// Commodity master data and seeding live in src/lib/commodity-masters.ts (also used when a new shop is created).
import { seedCommodityMasters } from '../src/lib/commodity-masters.js';

export {
  seedCommodityMasters,
  type CategorySeed,
  type CommodityMasterSeedResult,
  type SubCategorySeed,
  type SubItemSeed,
} from '../src/lib/commodity-masters.js';

/** Run standalone: npm run db:seed-masters */
async function main() {
  const { basePrisma, prisma } = await import('../src/lib/prisma.js');
  const { refreshCommodityIdCache } = await import('../src/lib/interest.js');
  const { runWithTenant } = await import('../src/lib/tenant-context.js');
  // Seeds the shop given by SEED_TENANT_SLUG (default: the first shop, "default").
  const slug = process.env.SEED_TENANT_SLUG ?? 'default';
  try {
    const tenant = await basePrisma.tenant.findUnique({ where: { slug } });
    if (!tenant) throw new Error(`Shop "${slug}" not found. Run npm run db:seed first.`);
    await runWithTenant(tenant.id, async () => {
      await seedCommodityMasters(prisma);
      await refreshCommodityIdCache();
    });
  } finally {
    await basePrisma.$disconnect();
  }
}

const isDirectRun = process.argv[1]?.replace(/\\/g, '/').endsWith('seed-commodity-masters.ts');
if (isDirectRun) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
