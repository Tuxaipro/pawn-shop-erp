/**
 * Register a shop that already exists in the shop ERP (made with its create-shop CLI or seed, not
 * through signup) as an active client, so central sign-in (/signin) can find it by the owner's
 * mobile and it shows in the admin app. Nothing is charged: no AutoPay mandate, no next charge date.
 *
 *   npx tsx src/cli/link-shop.ts --slug default --name "Kabilan Pawn Shop" --owner-name "Kabilan" \
 *     --mobile 9876500001 [--plan business] [--branches 2] [--erp-tenant-id 1]
 *
 * Safe to run again: an existing client with this shop id is updated.
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { normalizeMobile } from '../lib/mpin.js';
import { prisma } from '../lib/prisma.js';
import { currentPlan } from '../billing/billing.service.js';

const { values } = parseArgs({
  options: {
    slug: { type: 'string' },
    name: { type: 'string' },
    'owner-name': { type: 'string' },
    mobile: { type: 'string' },
    plan: { type: 'string', default: 'business' },
    branches: { type: 'string', default: '1' },
    state: { type: 'string', default: 'Tamil Nadu' },
    'erp-tenant-id': { type: 'string' },
  },
});

async function main() {
  const { slug, name, mobile: rawMobile } = values;
  const ownerName = values['owner-name'];
  if (!slug || !name || !ownerName || !rawMobile) {
    throw new Error('Usage: link-shop --slug <shop-id> --name <shop name> --owner-name <name> --mobile <owner mobile> [--plan starter|business|enterprise] [--branches N] [--erp-tenant-id N]');
  }
  const mobile = normalizeMobile(rawMobile);
  if (!mobile) throw new Error('Enter a valid 10-digit mobile number');
  const plan = await currentPlan(values.plan!);
  const taken = await prisma.client.findUnique({ where: { mobile } });
  if (taken && taken.slug !== slug) throw new Error(`Mobile ${mobile} already belongs to shop ${taken.slug}`);

  const data = {
    shopName: name,
    ownerName,
    mobile,
    state: values.state!,
    planId: plan.id,
    branches: Math.max(1, Number(values.branches) || 1),
    status: 'active',
    activatedAt: new Date(),
    ...(values['erp-tenant-id'] ? { erpTenantId: Number(values['erp-tenant-id']) } : {}),
  };
  const client = await prisma.client.upsert({ where: { slug }, update: data, create: { slug, ...data } });
  console.log(`Linked: ${client.shopName} (${client.slug}), owner ${client.ownerName} ${client.mobile}, ${plan.code} plan, active.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
