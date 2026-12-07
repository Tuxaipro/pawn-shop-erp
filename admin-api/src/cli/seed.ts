/** Default plans (placeholders until pricing is approved) and gateway rows. Safe to run again. */
import 'dotenv/config';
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

async function main() {
  for (const p of PLANS) {
    const exists = await prisma.plan.findFirst({ where: { code: p.code } });
    if (!exists) await prisma.plan.create({ data: { ...p, version: 1, isCurrent: true } });
  }
  for (const g of ['razorpay', 'cashfree']) {
    await prisma.gatewayConfig.upsert({ where: { gateway: g }, update: {}, create: { gateway: g, isDefault: g === 'razorpay' } });
  }
  console.log('Control plane seed done');
  await prisma.$disconnect();
}

void main();
