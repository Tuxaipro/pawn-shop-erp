/**
 * Create a shop (tenant) with its owner login and default masters.
 *   dev:  SHOP_OWNER_MPIN=482916 npx tsx src/cli/create-shop.ts --name "Sri Lakshmi Bankers" \
 *           --slug sri-lakshmi --owner-name "R. Kumar" --owner-mobile 9876543210
 *   prod: node dist/cli/create-shop.js ...   (on-premise first run: --slug default)
 * The owner's 6-digit MPIN is read from SHOP_OWNER_MPIN so it does not end up in shell history.
 */
import { parseArgs } from 'node:util';
import { basePrisma } from '../lib/prisma.js';
import { provisionTenant } from '../lib/tenant-provisioning.js';

const { values } = parseArgs({
  options: {
    name: { type: 'string' },
    slug: { type: 'string' },
    'owner-name': { type: 'string' },
    'owner-mobile': { type: 'string' },
    branch: { type: 'string' },
  },
});

const mpin = process.env.SHOP_OWNER_MPIN;
if (!values.name || !values.slug || !values['owner-name'] || !values['owner-mobile'] || !mpin) {
  console.error(
    'Usage: SHOP_OWNER_MPIN=<6 digits> create-shop --name <shop name> --slug <shop-id> --owner-name <name> --owner-mobile <mobile> [--branch <name>]'
  );
  process.exit(1);
}

provisionTenant({
  shopName: values.name,
  slug: values.slug,
  ownerName: values['owner-name'],
  ownerMobile: values['owner-mobile'],
  ownerMpin: mpin,
  branchName: values.branch,
})
  .then((r) =>
    console.log(`Shop ready: tenant ${r.tenantId} (${r.slug}), branch ${r.branchId}. Owner signs in with mobile ${values['owner-mobile']} and the MPIN you set.`)
  )
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => basePrisma.$disconnect());
