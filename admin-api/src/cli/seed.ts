/** Default plans (placeholders until pricing is approved), gateway rows and the first admin owner (from .env). Safe to run again. */
import 'dotenv/config';
import { hashMpin, mpinProblem, normalizeMobile } from '../lib/mpin.js';
import { prisma } from '../lib/prisma.js';

const PLANS = [
  {
    code: 'starter',
    name: 'Starter',
    basePrice: 999,
    includedBranches: 1,
    extraBranchPrice: 0,
    maxBranches: 1,
    maxStaff: 2,
    yearlyMonths: 10,
    yearlyPrice: null,
    sortOrder: 1,
    features: ['whatsapp', 'upi', 'portal'],
  },
  {
    code: 'business',
    name: 'Business',
    basePrice: 2499,
    includedBranches: 2,
    extraBranchPrice: 599,
    maxBranches: 6,
    maxStaff: null,
    yearlyMonths: 10,
    yearlyPrice: null,
    sortOrder: 2,
    features: ['whatsapp', 'upi', 'portal', 'repledge', 'auctions', 'vault', 'gl', 'investments', 'approvals', 'registers'],
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    basePrice: 6999,
    includedBranches: 1,
    extraBranchPrice: 0,
    maxBranches: null,
    maxStaff: null,
    yearlyMonths: 10,
    yearlyPrice: 59990,
    sortOrder: 3,
    features: ['whatsapp', 'upi', 'portal', 'repledge', 'auctions', 'vault', 'gl', 'investments', 'approvals', 'registers', 'gst', 'api'],
  },
];

/**
 * The first admin owner, from FIRST_ADMIN_MOBILE + FIRST_ADMIN_MPIN in .env (never from the repo:
 * a 6-digit MPIN is guessable from its hash). Created once; an existing login is left alone, so an
 * MPIN changed in the app is not reset by the next migrate. To reset it use `npm run admin:create`.
 */
async function ensureFirstAdmin() {
  const rawMobile = process.env.FIRST_ADMIN_MOBILE?.trim();
  const mpin = process.env.FIRST_ADMIN_MPIN?.trim();
  if (!rawMobile && !mpin) return;
  const mobile = normalizeMobile(rawMobile ?? '');
  if (!mobile) throw new Error('FIRST_ADMIN_MOBILE must be a valid 10-digit mobile number');
  const problem = mpinProblem(mpin ?? '');
  if (problem) throw new Error(`FIRST_ADMIN_MPIN: ${problem}`);
  if (await prisma.adminUser.findUnique({ where: { mobile } })) {
    console.log(`First admin ${mobile}: already there, left as it is`);
    return;
  }
  await prisma.adminUser.create({
    data: { mobile, name: process.env.FIRST_ADMIN_NAME?.trim() || 'Owner', role: 'owner', mpinHash: await hashMpin(mpin!) },
  });
  console.log(`First admin ${mobile} (owner) created. Turn on 2-step sign-in after signing in.`);
}

async function main() {
  for (const p of PLANS) {
    const exists = await prisma.plan.findFirst({ where: { code: p.code } });
    if (!exists) await prisma.plan.create({ data: { ...p, version: 1, isCurrent: true } });
  }
  for (const g of ['razorpay', 'cashfree']) {
    await prisma.gatewayConfig.upsert({ where: { gateway: g }, update: {}, create: { gateway: g, isDefault: g === 'razorpay' } });
  }
  await ensureFirstAdmin();
  console.log('Control plane seed done');
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  await prisma.$disconnect();
  process.exit(1);
});
