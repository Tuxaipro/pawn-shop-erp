/**
 * Demo shops for testing: one shop on each plan (Starter, Business, Enterprise) with staff in
 * every role, customers, pledges in every state (due today, overdue, ready for auction, at bank,
 * closed), today's cash, vault packets and pending approvals.
 *
 *   npm run db:seed-demo
 *
 * Safe to run again: a shop that already has demo customers is left as it is.
 * If the control plane (admin-api `npm run seed:demo`) created the shops first, their plan
 * entitlements are kept; otherwise the shops are created here with every feature on.
 *
 * Every demo login signs in with its mobile number and the MPIN 482916 (local and test use only).
 * Pick shops with --shop: npm run db:seed-demo -- --shop demo-business
 */
import { parseArgs } from 'node:util';
import { Prisma, type UserRole } from '@prisma/client';
import { basePrisma, prisma } from '../src/lib/prisma.js';
import { runWithTenant } from '../src/lib/tenant-context.js';
import { hashMpin } from '../src/lib/login-credentials.js';
import { provisionTenant } from '../src/lib/tenant-provisioning.js';
import { seedCommodityMasters } from '../src/lib/commodity-masters.js';
import { refreshCommodityIdCache } from '../src/lib/interest.js';
import { seedInterestSlabsForBranch } from '../src/lib/interest-slabs.js';
import { DEFAULT_GL_ACCOUNTS } from '../src/lib/tenant-provisioning.js';
import { packetCode } from '../src/lib/packet-code.js';
import { buildLoanInterestCalc } from '../src/lib/loan-helper.js';
import { addCalendarDays, parseDateOnly, todayInIndia } from '../src/lib/loan-dates.js';
import { refuseOnProduction } from './seed-guard.js';

/** MPIN for every demo login (local and test use only). */
export const DEMO_MPIN = '482916';

type Plan = 'starter' | 'business' | 'enterprise';

interface DemoShop {
  slug: string;
  plan: Plan;
  shopName: string;
  ownerName: string;
  branches: { code: string; name: string; state: string }[];
  /** Roles besides the owner; each gets the next demo mobile number */
  staff: { role: UserRole; name: string; branch: number }[];
  modules: { bankLoans: boolean; auctions: boolean; investments: boolean; gl: boolean; notifications: boolean };
  loansPerBranch: number;
}

const ALL_ROLES: { role: UserRole; name: string }[] = [
  { role: 'BRANCH_MANAGER', name: 'Meena' },
  { role: 'CASHIER', name: 'Priya' },
  { role: 'APPRAISER', name: 'Ramesh' },
  { role: 'ACCOUNTANT', name: 'Lakshmi' },
  { role: 'AUDITOR', name: 'Arjun' },
];

export const DEMO_SHOPS: DemoShop[] = [
  {
    slug: 'demo-starter',
    plan: 'starter',
    shopName: 'Kabilan Pawn Shop',
    ownerName: 'Kabilan',
    branches: [{ code: 'MAIN', name: 'Main branch', state: 'TN' }],
    // Starter allows 2 staff logins: the owner and one cashier.
    staff: [{ role: 'CASHIER', name: 'Priya', branch: 0 }],
    modules: { bankLoans: false, auctions: false, investments: false, gl: false, notifications: true },
    loansPerBranch: 30,
  },
  {
    slug: 'demo-business',
    plan: 'business',
    shopName: 'Sri Murugan Bankers',
    ownerName: 'Senthil',
    branches: [
      { code: 'MAIN', name: 'Main branch', state: 'TN' },
      { code: 'NORTH', name: 'North branch', state: 'TN' },
    ],
    staff: ALL_ROLES.map((r) => ({ ...r, branch: 0 })),
    modules: { bankLoans: true, auctions: true, investments: true, gl: true, notifications: true },
    loansPerBranch: 34,
  },
  {
    slug: 'demo-enterprise',
    plan: 'enterprise',
    shopName: 'Sri Lakshmi Gold Finance',
    ownerName: 'Head office',
    branches: [
      { code: 'ANNA', name: 'Anna Nagar', state: 'TN' },
      { code: 'RSPURAM', name: 'RS Puram', state: 'TN' },
      { code: 'NORTH', name: 'North', state: 'TN' },
    ],
    staff: [
      ...ALL_ROLES.map((r) => ({ ...r, branch: 0 })),
      { role: 'BRANCH_MANAGER' as UserRole, name: 'Suresh', branch: 1 },
      { role: 'CASHIER' as UserRole, name: 'Divya', branch: 1 },
      { role: 'BRANCH_MANAGER' as UserRole, name: 'Karthik', branch: 2 },
    ],
    modules: { bankLoans: true, auctions: true, investments: true, gl: true, notifications: true },
    loansPerBranch: 36,
  },
];

/** Demo mobile numbers: 98 + shop number + 00000 + login number, e.g. 9820000001 for shop 2's owner. */
export const demoMobile = (shopIndex: number, login: number) => `98${shopIndex + 1}00000${String(login).padStart(2, '0')}`;
const shopIndex = (shop: DemoShop) => DEMO_SHOPS.indexOf(shop);
/** Old demo logins used these emails; kept only to find and convert them. */
const legacyStaffEmail = (slug: string, role: UserRole, name: string) =>
  `${role === 'BRANCH_MANAGER' ? 'manager' : role.toLowerCase()}${name === 'Suresh' || name === 'Divya' || name === 'Karthik' ? `.${name.toLowerCase()}` : ''}@${slug}.test`;

const FIRST = ['Anitha', 'Murugan', 'Selvi', 'Ganesan', 'Kavitha', 'Rajesh', 'Saraswathi', 'Vignesh', 'Revathi', 'Palani', 'Deepa', 'Karuppasamy', 'Malathi', 'Bala', 'Shanthi', 'Mani', 'Jothi', 'Ravi', 'Sumathi', 'Kumar', 'Valli', 'Sekar', 'Uma', 'Prakash', 'Gomathi', 'Velu', 'Indira', 'Arun'];
const LAST = ['R', 'S', 'K', 'M', 'P', 'V', 'T', 'N'];
const TOWNS = ['Usilampatti', 'Madurai', 'Theni', 'Dindigul', 'Peraiyur', 'Chellampatti', 'Thirumangalam', 'Batlagundu'];
const BANKS = ['Indian Bank', 'Canara Bank', 'SBI'];

/** Deterministic pseudo-random numbers so every run builds the same shop. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

const dateOnly = (iso: string) => parseDateOnly(iso);
/** A timestamp today at hh:mm Indian time. */
function todayAt(today: string, hh: number, mm: number) {
  return new Date(`${today}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`);
}

async function ensureShop(shop: DemoShop, mpinHash: string) {
  let tenant = await basePrisma.tenant.findUnique({ where: { slug: shop.slug } });
  if (!tenant) {
    const out = await provisionTenant({
      shopName: shop.shopName,
      slug: shop.slug,
      ownerName: shop.ownerName,
      ownerMobile: demoMobile(shopIndex(shop), 1),
      ownerMpinHash: mpinHash,
      branchName: shop.branches[0].name,
      language: 'ta',
    });
    tenant = await basePrisma.tenant.findUniqueOrThrow({ where: { id: out.tenantId } });
    console.log(`  created shop ${shop.slug} (no control plane entitlements: every feature on)`);
  }
  return tenant;
}

/**
 * The owner and staff logins, with mobile numbers and the demo MPIN. Runs every time, so a shop
 * seeded before mobile + MPIN sign-in gets its logins converted. Returns user ids by staff index.
 */
async function ensureLogins(shop: DemoShop, mpinHash: string, branchIds: number[]) {
  const i = shopIndex(shop);
  const login = { mpinHash, failedLogins: 0, lockedUntil: null };
  const owner = await prisma.user.findFirstOrThrow({ where: { role: 'SUPER_ADMIN' }, orderBy: { id: 'asc' } });
  await prisma.user.update({ where: { id: owner.id }, data: { mobileNo: demoMobile(i, 1), ...login } });
  const ids: number[] = [];
  for (const [n, s] of shop.staff.entries()) {
    const mobileNo = demoMobile(i, n + 2);
    const existing =
      (await prisma.user.findFirst({ where: { mobileNo } })) ??
      (await prisma.user.findFirst({ where: { email: legacyStaffEmail(shop.slug, s.role, s.name) } }));
    const u = existing
      ? await prisma.user.update({ where: { id: existing.id }, data: { mobileNo, ...login } })
      : await prisma.user.create({
          data: { mobileNo, ...login, name: s.name, role: s.role, branchId: branchIds[s.branch], preferredLanguage: 'en' },
        });
    ids.push(u.id);
  }
  return { ownerId: owner.id, staffIds: ids };
}

async function fillShop(shop: DemoShop, mpinHash: string, tenantId: number) {
  if (await prisma.customer.findFirst({ where: { legacyRef: 'demo-1' } })) {
    const branches = await prisma.branch.findMany({ orderBy: { id: 'asc' }, select: { id: true } });
    await ensureLogins(shop, mpinHash, branches.map((b) => b.id));
    console.log(`  ${shop.slug}: demo data already there, logins updated`);
    return;
  }
  const today = todayInIndia();
  const r = rng(shop.slug.length * 7919);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length) % a.length];

  // Shop settings: cash limit, modules for the plan, vault in simple mode.
  await prisma.organizationSettings.update({
    where: { tenantId },
    data: {
      companyName: shop.shopName,
      proprietor: `Prop.: ${shop.ownerName}`,
      cashLimit: 500000,
      moduleBankLoansEnabled: shop.modules.bankLoans,
      moduleAuctionsEnabled: shop.modules.auctions,
      moduleInvestmentsEnabled: shop.modules.investments,
      moduleGlEnabled: shop.modules.gl,
      moduleNotificationsEnabled: shop.modules.notifications,
    },
  });

  // Branches (the first one exists from provisioning).
  const branchIds: number[] = [];
  for (const [i, b] of shop.branches.entries()) {
    const existing = i === 0 ? await prisma.branch.findFirst({ orderBy: { id: 'asc' } }) : await prisma.branch.findFirst({ where: { code: b.code } });
    const data = {
      code: b.code,
      name: b.name,
      state: b.state,
      address: `${12 + i} Bazaar Street, ${TOWNS[i]}`,
      phone: `9486${String(712212 + i * 1111).padStart(6, '0')}`,
      whatsapp: `9486${String(712212 + i * 1111).padStart(6, '0')}`,
      licenceNo: `PBL/MDU/${2021 + i}/${410 + i}`,
      // The second branch's licence runs out in 40 days, so the renewal reminder shows.
      licenceExpiry: dateOnly(addCalendarDays(today, i === 1 ? 40 : 400)),
      upiVpa: `${shop.slug.replace('demo-', '')}${i}@okaxis`,
      upiPayeeName: shop.shopName,
      upiEnabled: true,
    };
    const row = existing ? await prisma.branch.update({ where: { id: existing.id }, data }) : await prisma.branch.create({ data });
    branchIds.push(row.id);
    if (!existing) {
      await seedInterestSlabsForBranch(row.id);
      for (const a of DEFAULT_GL_ACCOUNTS) {
        await prisma.glAccount.upsert({ where: { branchId_code: { branchId: row.id, code: a.code } }, update: {}, create: { branchId: row.id, ...a } });
      }
    }
  }

  // Staff in every role the plan allows.
  const userIds: Partial<Record<UserRole, number>> = {};
  const owner = await prisma.user.findFirstOrThrow({ where: { role: 'SUPER_ADMIN' } });
  userIds.SUPER_ADMIN = owner.id;
  const logins = await ensureLogins(shop, mpinHash, branchIds);
  for (const [n, s] of shop.staff.entries()) {
    if (s.branch === 0) userIds[s.role] = logins.staffIds[n];
  }
  const cashierId = userIds.CASHIER ?? owner.id;

  // Today's gold rates (KDM 916 and hallmark at the same rate, ordinary a little lower).
  for (const [purityId, rate] of [
    [1, 7150],
    [2, 6600],
    [3, 7150],
  ] as const) {
    const exists = await prisma.metalRate.findFirst({ where: { purityId, branchId: null, effectiveDate: dateOnly(today) } });
    if (!exists && (await prisma.purity.findUnique({ where: { id: purityId } }))) {
      await prisma.metalRate.create({ data: { purityId, ratePerGram: rate, effectiveDate: dateOnly(today), createdBy: owner.id } });
    }
  }

  const masters = await seedCommodityMasters(prisma);
  await refreshCommodityIdCache();
  const gold = masters.categoriesByNameEn.get('gold')!;
  const silver = masters.categoriesByNameEn.get('silver')!;
  const items = [...masters.subItemsByKey.values()];
  const goldItems = items.filter((i) => i.commodityTypeId === gold.id);
  const silverItems = items.filter((i) => i.commodityTypeId === silver.id);

  // Customers.
  const customers: { id: bigint }[] = [];
  const nCustomers = 14 + shop.branches.length * 8;
  for (let i = 0; i < nCustomers; i++) {
    const name = `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}`;
    const kyc = i % 5 !== 3;
    const c = await prisma.customer.create({
      data: {
        customerId: BigInt(9001 + i),
        legacyRef: `demo-${i + 1}`,
        name,
        fatherHusbandName: `${pick(FIRST)} ${pick(LAST)}`,
        address1: `${10 + i}, ${pick(['Gandhi', 'Nehru', 'Kamarajar', 'Periyar'])} Street`,
        city: TOWNS[i % TOWNS.length],
        state: 'Tamil Nadu',
        pinCode: '625532',
        mobileNo: `98${String(43000000 + i * 7919).slice(0, 8)}`,
        whatsappNo: `98${String(43000000 + i * 7919).slice(0, 8)}`,
        aadhaarLast4: kyc ? String(1000 + ((i * 37) % 9000)).slice(0, 4) : '',
        whatsappOptIn: i % 4 !== 1,
        whatsappOptInAt: i % 4 !== 1 ? new Date() : null,
        whatsappOptInSource: i % 4 !== 1 ? 'counter' : null,
        isBlacklisted: i === nCustomers - 1,
        blacklistReason: i === nCustomers - 1 ? 'Demo: watch-list example' : '',
        preferredLanguage: i % 3 === 0 ? 'en' : 'ta',
        createdBy: BigInt(owner.id),
        updatedBy: BigInt(owner.id),
      },
    });
    customers.push({ id: c.id });
  }

  // Pledges in every state, per branch.
  const plan: { kind: 'today' | 'due' | 'overdue' | 'auction' | 'bank' | 'open' | 'closed'; n: number }[] = [
    { kind: 'today', n: 4 },
    { kind: 'due', n: 5 },
    { kind: 'overdue', n: 6 },
    { kind: 'auction', n: 3 },
    { kind: 'bank', n: 4 },
    { kind: 'closed', n: 3 },
  ];
  for (const [bi, branchId] of branchIds.entries()) {
    const branch = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
    let nextPacket = branch.nextPacketNo;
    let invoice = 20400 + bi * 10000;
    const used = plan.reduce((a, p) => a + p.n, 0);
    const kinds = [...plan, { kind: 'open' as const, n: Math.max(4, shop.loansPerBranch - used) }].flatMap((p) => Array.from({ length: p.n }, () => p.kind));
    const bankLoans: { loanId: bigint; customerId: bigint; amount: number }[] = [];
    let todayMinute = 32;

    for (const [li, kind] of kinds.entries()) {
      const isSilver = kind === 'open' && li % 7 === 0;
      const weight = isSilver ? Math.round(150 + r() * 300) : Math.round((4 + r() * 36) * 1000) / 1000;
      const rate = isSilver ? 85 : 7150;
      const amount = Math.round((weight * rate * (isSilver ? 0.7 : 0.72)) / 500) * 500;
      const interest = isSilver ? 2.5 : pick([1.5, 1.75, 2]);
      let renewal: string;
      let loanDate: string;
      if (kind === 'today') {
        loanDate = today;
        renewal = addCalendarDays(today, 365);
      } else if (kind === 'due') {
        renewal = today;
        loanDate = addCalendarDays(today, -365);
      } else if (kind === 'overdue') {
        renewal = addCalendarDays(today, -(5 + Math.floor(r() * 55)));
        loanDate = addCalendarDays(renewal, -365);
      } else if (kind === 'auction') {
        renewal = addCalendarDays(today, -(95 + Math.floor(r() * 60)));
        loanDate = addCalendarDays(renewal, -365);
      } else {
        loanDate = addCalendarDays(today, -(10 + Math.floor(r() * 300)));
        renewal = addCalendarDays(loanDate, 365);
      }
      const itemPool = isSilver ? silverItems : goldItems;
      // Mix items: some pledges hold one item, others two or three different ones (e.g. chain + ring),
      // with the pledge's weight split between them so the totals still match.
      const nLines = [1, 2, 3, 2, 1][li % 5];
      const lineItems = [...new Set(Array.from({ length: nLines }, (_, k) => itemPool[(li + k * 7) % itemPool.length]))];
      const shares = lineItems.length === 3 ? [0.5, 0.3, 0.2] : lineItems.length === 2 ? [0.6, 0.4] : [1];
      const lineWeights = shares.map((s) => Math.round(weight * s * 1000) / 1000);
      lineWeights[lineWeights.length - 1] = Math.round((weight - lineWeights.slice(0, -1).reduce((a, w) => a + w, 0)) * 1000) / 1000;
      const customer = customers[(li * 3 + bi * 5) % customers.length];
      const createdOn = kind === 'today' ? todayAt(today, 9 + Math.floor(todayMinute / 60), todayMinute % 60) : dateOnly(loanDate);
      if (kind === 'today') todayMinute += 47;

      const loan = await prisma.loan.create({
        data: {
          customerId: customer.id,
          invoiceNo: BigInt(invoice++),
          loanDate: dateOnly(loanDate),
          loanCondition: 2,
          loanCustomerType: 1,
          commodityTypeId: isSilver ? silver.id : gold.id,
          netWeightGold: isSilver ? 0 : weight,
          netWeightSilver: isSilver ? weight : 0,
          loanAmount: amount,
          interest,
          renewalDate: dateOnly(renewal),
          marketValue: Math.round(weight * rate),
          eligibleAmount: Math.round(weight * rate * 0.75),
          ltvPercent: Math.round((amount / (weight * rate)) * 10000) / 100,
          ltvCapPercent: 75,
          isSettled: kind === 'closed' ? 1 : 0,
          isBillSettled: kind === 'closed' ? 1 : 0,
          settledAmount: kind === 'closed' ? Math.round(amount * 1.08) : 0,
          loanSettledDate: kind === 'closed' ? dateOnly(addCalendarDays(today, -Math.floor(r() * 20))) : null,
          branchId,
          createdOn,
          createdBy: BigInt(cashierId),
          updatedBy: BigInt(cashierId),
          items: {
            create: lineItems.map((item, k) => ({
              itemId: item.id,
              subCategoryId: item.subCategoryId,
              purityId: isSilver ? 2 : li % 5 === 0 ? 3 : 1,
              noOfItems: k === 0 ? 1 + (li % 3) : 1,
              grossWeight: Math.round((lineWeights[k] + (isSilver ? 0 : 0.4)) * 1000) / 1000,
              netWeight: lineWeights[k],
              rateApplied: rate,
              itemValue: Math.round(lineWeights[k] * rate),
            })),
          },
        },
      });

      if (kind !== 'closed') {
        await prisma.vaultPacket.create({
          data: {
            branchId,
            loanId: loan.id,
            code: packetCode(branch.code, nextPacket++),
            lockerNo: `L-${1 + (li % 6)}`,
            status: kind === 'bank' ? 'at_bank' : 'in_vault',
            createdOn,
          },
        });
      }
      if (kind === 'bank') bankLoans.push({ loanId: loan.id, customerId: customer.id, amount });
      if (kind === 'auction' && li % 2 === 0 && shop.modules.auctions) {
        await prisma.auctionNotice.create({
          data: { loanId: loan.id, noticeDate: dateOnly(addCalendarDays(today, -7)), auctionDate: dateOnly(addCalendarDays(today, 14)), status: 'notified' },
        });
      }
      // Interest paid on open pledges, spread over today and the last six days (for the 7-day chart).
      if (kind === 'open' || (kind === 'bank' && li % 2 === 0)) {
        const daysAgo = li % 7;
        const interestPart = Math.round(amount * (Number(interest) / 100));
        const principalPart = li % 2 === 0 ? 0 : 5000;
        await prisma.loanPartPayment.create({
          data: {
            loanId: loan.id,
            amount: interestPart + principalPart,
            interestPart,
            principalPart,
            payDate: dateOnly(addCalendarDays(today, -daysAgo)),
            paymentMode: li % 4 === 0 ? 'upi' : 'cash',
            createdBy: BigInt(cashierId),
            createdAt: daysAgo === 0 ? todayAt(today, 11, li % 60) : dateOnly(addCalendarDays(today, -daysAgo)),
          },
        });
      }
    }
    await prisma.branch.update({ where: { id: branchId }, data: { nextPacketNo: nextPacket } });

    // Bank re-pledge batch for the "at bank" pledges.
    if (bankLoans.length) {
      const total = bankLoans.reduce((a, b) => a + Math.round(b.amount * 0.8), 0);
      // A 6-month bank loan: the first branch's falls due in a few days, the second's is already
      // overdue, so the dashboard and the batches page show both cases.
      const maturity = addCalendarDays(today, bi % 2 === 0 ? 8 : -12);
      const pledgedOn = addCalendarDays(maturity, -182);
      const batch = await prisma.bankPledgeBatch.create({
        data: {
          branchId,
          bankName: BANKS[bi % BANKS.length],
          bankLoanNo: `AGL${pledgedOn.replace(/-/g, '').slice(2)}${bi}`,
          amount: total,
          balance: total,
          ratePercent: 9.25,
          pledgeDate: dateOnly(pledgedOn),
          maturityDate: dateOnly(maturity),
          createdBy: owner.id,
        },
      });
      for (const b of bankLoans) {
        await prisma.bankDeposit.create({
          data: {
            loanId: b.loanId,
            customerId: b.customerId,
            bankName: batch.bankName,
            receiptNo: batch.bankLoanNo,
            depositAmount: Math.round(b.amount * 0.8),
            depositDate: batch.pledgeDate,
            maturityDate: batch.maturityDate,
            batchId: batch.id,
          },
        });
      }
    }

    // Today's drawer: opening cash and two expenses.
    await prisma.dailyCashBalance.upsert({
      where: { branchId_balanceDate: { branchId, balanceDate: dateOnly(today) } },
      update: { openingBalance: 450000 + bi * 50000 },
      create: { branchId, balanceDate: dateOnly(today), openingBalance: 450000 + bi * 50000 },
    });
    for (const [desc, amt] of [
      ['Tea and snacks', 240],
      ['Electricity bill', 3850],
    ] as const) {
      await prisma.incomeExpense.create({
        data: { userName: 'Priya', description: desc, category: 2, amount: amt, entryDate: dateOnly(today), branchId, createdBy: BigInt(cashierId) },
      });
    }
  }

  // Staff advances (every plan) and investors (plans with the investments feature).
  const main = branchIds[0];
  for (const [name, amount, recovered, daysAgo] of [
    ['Priya', 10000, 5000, 57],
    ['Ramesh', 6000, 0, 13],
  ] as const) {
    const adv = await prisma.payAdvance.create({
      data: {
        branchId: main,
        advanceType: 'employee',
        partyName: name,
        amount,
        balance: amount - recovered,
        advanceDate: dateOnly(addCalendarDays(today, -daysAgo)),
        dueDate: dateOnly(addCalendarDays(today, 120 - daysAgo)),
        purpose: 'Salary advance',
        createdBy: owner.id,
      },
    });
    if (recovered) {
      await prisma.payAdvanceRecovery.create({
        data: { payAdvanceId: adv.id, amount: recovered, recoveryDate: dateOnly(addCalendarDays(today, -27)), notes: 'Deducted from salary' },
      });
    }
  }
  if (shop.modules.investments) {
    for (const [type, name, amount, pct, monthsAgo] of [
      ['owner', shop.ownerName, 2000000, 0, 60],
      ['partner', 'K. Meena', 800000, 12, 19],
      ['partner', 'R. Sankar', 600000, 9, 10],
    ] as const) {
      const inv = await prisma.investment.create({
        data: {
          branchId: main,
          investorType: type,
          investorName: name,
          amount,
          profitSharePct: pct,
          investmentDate: dateOnly(addCalendarDays(today, -monthsAgo * 30)),
          purpose: 'Working capital',
          createdBy: owner.id,
        },
      });
      await prisma.investmentTransaction.create({
        data: { investmentId: inv.id, txnType: 'deposit', amount, txnDate: dateOnly(addCalendarDays(today, -monthsAgo * 30)), notes: 'Opening capital' },
      });
    }
  }

  // Pending approvals for the owner / manager (Business and Enterprise have the approvals feature).
  if (shop.plan !== 'starter') {
    const fresh = await prisma.loan.findMany({ where: { branchId: main, loanDate: dateOnly(today) }, orderBy: { id: 'asc' }, take: 1 });
    const overdue = await prisma.loan.findMany({
      where: { branchId: main, isSettled: 0, renewalDate: { lt: dateOnly(today) } },
      include: { partPayments: true },
      take: 1,
    });
    const expires = new Date(Date.now() + 24 * 3600_000);
    const requester = userIds.CASHIER ?? owner.id;
    if (fresh[0]) {
      await prisma.approvalRequest.create({
        data: {
          branchId: main,
          types: ['loan_delete'],
          action: 'loan.delete',
          entity: 'loan',
          entityId: String(fresh[0].id),
          summary: `Delete receipt ${fresh[0].invoiceNo} · entered twice by mistake`,
          amount: fresh[0].loanAmount,
          payload: { loanId: Number(fresh[0].id), branchId: main },
          requestedBy: requester,
          requestedAt: new Date(Date.now() - 4 * 60_000),
          expiresAt: expires,
        },
      });
    }
    if (overdue[0]) {
      const calc = buildLoanInterestCalc(overdue[0], dateOnly(today));
      const due = Math.round(calc?.netPayable ?? Number(overdue[0].loanAmount));
      await prisma.approvalRequest.create({
        data: {
          branchId: main,
          types: ['interest_waiver'],
          action: 'loan.close',
          entity: 'loan',
          entityId: String(overdue[0].id),
          summary: `Receipt ${overdue[0].invoiceNo} · waive ₹500 at closing`,
          amount: new Prisma.Decimal(500),
          payload: { loanId: Number(overdue[0].id), branchId: main, input: { settledAmount: due - 500, loanSettledDate: today, interestDisAmt: 500 } },
          requestedBy: userIds.BRANCH_MANAGER ?? requester,
          requestedAt: new Date(Date.now() - 22 * 60_000),
          expiresAt: expires,
        },
      });
    }
  }
  console.log(`  ${shop.slug}: ${shop.branches.length} branch(es), ${shop.staff.length + 1} logins, ${customers.length} customers`);
}

export async function seedDemo(only?: string[]) {
  const shops = only?.length ? DEMO_SHOPS.filter((d) => only.includes(d.slug)) : DEMO_SHOPS;
  if (only?.length && shops.length !== only.length) throw new Error(`Unknown demo shop. Pick from: ${DEMO_SHOPS.map((d) => d.slug).join(', ')}`);
  const mpinHash = await hashMpin(DEMO_MPIN);
  for (const shop of shops) {
    const tenant = await ensureShop(shop, mpinHash);
    await runWithTenant(tenant.id, () => fillShop(shop, mpinHash, tenant.id));
  }
  console.log(`
Demo logins (MPIN ${DEMO_MPIN}), at http://<shop-id>.localhost:5174:`);
  for (const shop of shops) {
    const i = shopIndex(shop);
    console.log(`  ${shop.slug} (${shop.shopName})`);
    console.log(`    ${'Owner'.padEnd(16)} ${shop.ownerName.padEnd(12)} ${demoMobile(i, 1)}`);
    shop.staff.forEach((s, n) => console.log(`    ${s.role.padEnd(16)} ${s.name.padEnd(12)} ${demoMobile(i, n + 2)}`));
  }
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('prisma/seed-demo.ts');
if (isMain) {
  refuseOnProduction('db:seed-demo');
  const { values } = parseArgs({ options: { shop: { type: 'string', multiple: true } } });
  seedDemo(values.shop)
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => basePrisma.$disconnect());
}
