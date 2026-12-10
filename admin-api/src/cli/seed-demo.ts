/**
 * Demo clients for testing, one on each plan, provisioned in the shop ERP with their real
 * (signed) plan entitlements, plus receipts, a failed debit, CRM leads and migrations.
 *
 *   1. start the shop ERP API (pawn-ts) so provisioning can reach it
 *   2. npm run seed:demo            (here, in admin-api)
 *   3. npm run db:seed-demo         (in pawn-ts: staff, customers, pledges…)
 *
 * Safe to run again. Demo owner logins: the client's mobile below + MPIN 482916, the same as pawn-ts prisma/seed-demo.ts (local use only).
 */
import 'dotenv/config';
import { hashMpin } from '../lib/mpin.js';
import { prisma } from '../lib/prisma.js';
import { refuseOnProduction } from './seed-guard.js';
import { addDays, addMonths, todayIST } from '../lib/dates.js';
import { activateClient, currentPlan, nextReceiptNumber } from '../billing/billing.service.js';

const DEMO_MPIN = '482916';

const CLIENTS = [
  { slug: 'demo-starter', plan: 'starter', shopName: 'Kabilan Pawn Shop', ownerName: 'Kabilan', mobile: '9810000001', branches: 1, cycle: 'monthly' },
  { slug: 'demo-business', plan: 'business', shopName: 'Sri Murugan Bankers', ownerName: 'Senthil', mobile: '9820000001', branches: 2, cycle: 'monthly' },
  { slug: 'demo-enterprise', plan: 'enterprise', shopName: 'Sri Lakshmi Gold Finance', ownerName: 'Head office', mobile: '9830000001', branches: 3, cycle: 'yearly' },
] as const;

const LEADS = [
  { name: 'Murali', shopName: 'Murali Jewel Loans', mobile: '9000000201', state: 'Tamil Nadu', branches: 1, stage: 'new', source: 'website', nextActionDays: 0, nextAction: 'Call back after 4 pm', expectedPlan: 'starter' },
  { name: 'Fathima', shopName: 'Crescent Gold Loans', mobile: '9000000202', state: 'Kerala', branches: 3, stage: 'demo_scheduled', source: 'whatsapp', nextActionDays: 0, nextAction: 'Demo on Zoom 11 am', expectedPlan: 'business' },
  { name: 'Venkatesh', shopName: 'Sri Venkateswara Bankers', mobile: '9000000203', state: 'Andhra Pradesh', branches: 6, stage: 'contacted', source: 'referral', nextActionDays: 2, nextAction: 'Send pricing for 6 branches', expectedPlan: 'enterprise' },
  { name: 'Anand', shopName: 'Anand Pawn Brokers', mobile: '9000000204', state: 'Karnataka', branches: 1, stage: 'lost', source: 'phone', nextActionDays: null, nextAction: null, expectedPlan: 'starter', lostReason: 'Price too high for one branch' },
  { name: 'Rekha', shopName: 'Rekha Finance', mobile: '9000000205', state: 'Tamil Nadu', branches: 2, stage: 'demo_done', source: 'website', nextActionDays: -1, nextAction: 'Follow up on trial', expectedPlan: 'business' },
] as const;

async function main() {
  refuseOnProduction('seed:demo');
  const mpinHash = await hashMpin(DEMO_MPIN);
  const today = todayIST();

  for (const c of CLIENTS) {
    const plan = await currentPlan(c.plan);
    let client = await prisma.client.findUnique({ where: { slug: c.slug } });
    if (!client) {
      client = await prisma.client.create({
        data: {
          slug: c.slug,
          shopName: c.shopName,
          ownerName: c.ownerName,
          mobile: c.mobile,
          state: 'Tamil Nadu',
          language: 'ta',
          planId: plan.id,
          cycle: c.cycle,
          branches: c.branches,
          mpinHash,
          status: 'pending_payment',
          gateway: 'razorpay',
          mandateStatus: 'active',
          mandateId: `mdt_demo_${c.plan}`,
          mandateMax: 15000,
          mandateExpiry: addMonths(today, 24),
        },
      });
    }
    if (client.status !== 'active') {
      client = await activateClient(client.id);
      console.log(`  ${c.slug}: ${client.status}${client.erpTenantId ? ` (shop ERP tenant ${client.erpTenantId})` : ' — is the shop ERP API running?'}`);
    } else {
      console.log(`  ${c.slug}: already active`);
    }

    // Receipts: the first payment (paid) and, for Business, last renewal's failed debit retrying.
    if (!(await prisma.receipt.findFirst({ where: { clientId: client.id } }))) {
      const monthly = plan.basePrice + Math.max(0, c.branches - plan.includedBranches) * plan.extraBranchPrice;
      const amount = c.cycle === 'yearly' ? plan.yearlyPrice ?? monthly * plan.yearlyMonths : monthly;
      await prisma.receipt.create({
        data: {
          number: await nextReceiptNumber(),
          clientId: client.id,
          kind: 'first',
          description: `${plan.name} plan · first ${c.cycle === 'yearly' ? 'year' : 'month'}`,
          lines: [{ label: `${plan.name} plan`, amount }],
          amount,
          status: 'paid',
          dueOn: today,
          periodStart: today,
          periodEnd: addMonths(today, c.cycle === 'yearly' ? 12 : 1),
          method: 'mandate',
          gateway: 'razorpay',
          gatewayRef: `pay_demo_${c.plan}`,
          paidAt: new Date(),
        },
      });
      if (c.plan === 'business') {
        await prisma.receipt.create({
          data: {
            number: await nextReceiptNumber(),
            clientId: client.id,
            kind: 'adjustment',
            description: 'Extra branch for the rest of the month',
            lines: [{ label: 'Branch add-on', amount: 599 }],
            amount: 599,
            status: 'failed',
            dueOn: addDays(today, -1),
            attempts: 1,
            nextRetryOn: addDays(today, 1),
            failureReason: 'Insufficient balance in the AutoPay account',
            method: 'mandate',
            gateway: 'razorpay',
          },
        });
      }
    }
    if (!(await prisma.usageSnapshot.findFirst({ where: { clientId: client.id } }))) {
      await prisma.usageSnapshot.create({
        data: { clientId: client.id, takenOn: today, branches: c.branches, staff: c.plan === 'starter' ? 2 : 6 + (c.branches - 1) * 2, openLoans: 27 * c.branches, customers: 14 + 8 * c.branches, whatsapp: 40 * c.branches, upi: 6 * c.branches },
      });
    }
    if (c.plan !== 'starter' && !(await prisma.migration.findFirst({ where: { clientId: client.id } }))) {
      await prisma.migration.create({
        data: {
          clientId: client.id,
          source: c.plan === 'business' ? 'excel' : 'other_software',
          fee: c.plan === 'business' ? 4999 : 14999,
          feePaid: true,
          stage: c.plan === 'business' ? 'trial_import' : 'owner_signoff',
          dueOn: addDays(today, 3),
          trialRuns: 1,
          notes: 'Demo migration',
        },
      });
    }
  }

  for (const l of LEADS) {
    if (await prisma.lead.findFirst({ where: { mobile: l.mobile } })) continue;
    const lead = await prisma.lead.create({
      data: {
        name: l.name,
        shopName: l.shopName,
        mobile: l.mobile,
        state: l.state,
        branches: l.branches,
        stage: l.stage,
        source: l.source,
        nextAction: l.nextAction,
        nextActionOn: l.nextActionDays == null ? null : addDays(today, l.nextActionDays),
        demoAt: l.stage === 'demo_scheduled' ? new Date(Date.now() + 3 * 3600_000) : null,
        expectedPlan: l.expectedPlan,
        lostReason: 'lostReason' in l ? l.lostReason : null,
        bestTime: 'After 4 pm',
        message: 'Demo lead',
      },
    });
    await prisma.leadActivity.create({ data: { leadId: lead.id, kind: 'note', text: 'Asked for a demo from the website form' } });
  }

  console.log('Control plane demo data done. Next: in pawn-ts run `npm run db:seed-demo`.');
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
