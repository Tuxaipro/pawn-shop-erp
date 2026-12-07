/**
 * Create a shop (tenant) with its owner login and default masters.
 *   dev:  npx tsx src/cli/create-shop.ts --name "Sri Lakshmi Bankers" --slug sri-lakshmi \
 *           --owner-name "R. Kumar" --owner-email owner@example.com
 *   prod: node dist/cli/create-shop.js ...   (on-premise first run: --slug default)
 * The password is read from SHOP_OWNER_PASSWORD so it does not end up in shell history.
 */
import { parseArgs } from 'node:util';
import { basePrisma } from '../lib/prisma.js';
import { provisionTenant } from '../lib/tenant-provisioning.js';

const { values } = parseArgs({
  options: {
    name: { type: 'string' },
    slug: { type: 'string' },
    'owner-name': { type: 'string' },
    'owner-email': { type: 'string' },
    branch: { type: 'string' },
  },
});

const password = process.env.SHOP_OWNER_PASSWORD;
if (!values.name || !values.slug || !values['owner-name'] || !values['owner-email'] || !password) {
  console.error(
    'Usage: SHOP_OWNER_PASSWORD=... create-shop --name <shop name> --slug <shop-id> --owner-name <name> --owner-email <email> [--branch <name>]'
  );
  process.exit(1);
}

provisionTenant({
  shopName: values.name,
  slug: values.slug,
  ownerName: values['owner-name'],
  ownerEmail: values['owner-email'],
  ownerPassword: password,
  branchName: values.branch,
})
  .then((r) => console.log(`Shop ready: tenant ${r.tenantId} (${r.slug}), branch ${r.branchId}. Sign in as ${values['owner-email']}.`))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => basePrisma.$disconnect());
