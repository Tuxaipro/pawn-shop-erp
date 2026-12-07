import bcrypt from 'bcryptjs';
import { basePrisma, prisma } from '../src/lib/prisma.js';
import { requireTenantId, runWithTenant } from '../src/lib/tenant-context.js';
import { DEFAULT_GL_ACCOUNTS, DEFAULT_NOTIFICATION_TEMPLATES } from '../src/lib/tenant-provisioning.js';
import { refreshCommodityIdCache } from '../src/lib/interest.js';
import { seedInterestSlabsForBranch } from '../src/lib/interest-slabs.js';
import { seedCommodityMasters, type CommodityMasterSeedResult } from './seed-commodity-masters.js';


async function seedOrganization() {
  await prisma.organizationSettings.upsert({
    where: { tenantId: requireTenantId() },
    update: {
      companyName: 'Kabilan Pawn Shop',
      proprietor: 'Prop.: M. Kabilan, M.E.,',
    },
    create: {
      companyName: 'Kabilan Pawn Shop',
      proprietor: 'Prop.: M. Kabilan, M.E.,',
    },
  });
}

async function seedBranch() {
  await prisma.branch.upsert({
    where: { id: 1 },
    update: {
      name: 'Main',
      address: 'Nagai kadai Pazar, Nadar New Street Usilampatti.',
      landline: '04552 - 250369',
      phone: '94867-12212',
      whatsapp: '94867-12212',
    },
    create: {
      id: 1,
      code: 'MAIN',
      name: 'Main',
      address: 'Nagai kadai Pazar, Nadar New Street Usilampatti.',
      landline: '04552 - 250369',
      phone: '94867-12212',
      whatsapp: '94867-12212',
    },
  });
  await prisma.branch.upsert({
    where: { id: 2 },
    update: {},
    create: { id: 2, code: 'NORTH', name: 'North Branch' },
  });
}

async function seedMasters(commodityMasters: CommodityMasterSeedResult) {
  const gold = commodityMasters.categoriesByNameEn.get('gold');
  const silver = commodityMasters.categoriesByNameEn.get('silver');

  await prisma.purity.upsert({
    where: { id: 1 },
    update: { nameTamil: 'KDM 916', nameEng: 'KDM 916' },
    create: { id: 1, nameTamil: 'KDM 916', nameEng: 'KDM 916' },
  });
  await prisma.purity.upsert({
    where: { id: 2 },
    update: { nameTamil: 'சாதாரண', nameEng: 'Ordinary' },
    create: { id: 2, nameTamil: 'சாதாரண', nameEng: 'Ordinary' },
  });
  await prisma.purity.upsert({
    where: { id: 3 },
    update: { nameTamil: 'ஹால்மார்க்', nameEng: 'Hallmark' },
    create: { id: 3, nameTamil: 'ஹால்மார்க்', nameEng: 'Hallmark' },
  });
  await prisma.purity.upsert({
    where: { id: 4 },
    update: { nameTamil: 'பொருந்தாது', nameEng: 'N/A' },
    create: { id: 4, nameTamil: 'பொருந்தாது', nameEng: 'N/A' },
  });

  await prisma.loanCondition.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, nameEn: 'Personal', nameTn: 'Personal' },
  });
  await prisma.loanCondition.upsert({
    where: { id: 2 },
    update: {},
    create: { id: 2, nameEn: 'General', nameTn: 'General' },
  });

  await prisma.loanCustomerType.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, nameEn: 'General', nameTn: 'General customer' },
  });
  await prisma.loanCustomerType.upsert({
    where: { id: 2 },
    update: {},
    create: { id: 2, nameEn: 'Other shop', nameTn: 'Other shop' },
  });

  if (gold && silver) {
    for (const branchId of [1, 2]) {
      await seedInterestSlabsForBranch(branchId);
    }
  }
}

async function seedCustomersAndLoan(commodityMasters: CommodityMasterSeedResult) {
  let customer = await prisma.customer.findFirst({ where: { customerId: 1000n } });
  if (!customer) {
    customer = await prisma.customer.create({
      data: {
        customerId: 1000n,
        name: 'Ramesh Kumar',
        fatherHusbandName: 'Suresh Kumar',
        address1: '12 MG Road',
        mobileNo: '9876543210',
        city: 'Chennai',
        state: 'Tamil Nadu',
        createdBy: 1n,
        updatedBy: 1n,
      },
    });
  }

  const gold = commodityMasters.categoriesByNameEn.get('gold');
  const chainSub = gold
    ? commodityMasters.subCategoriesByKey.get(`${gold.id}:chain`)
    : undefined;
  const chainItem =
    gold && chainSub
      ? commodityMasters.subItemsByKey.get(`${gold.id}:${chainSub.id}:chain`)
      : undefined;

  const existingLoan = await prisma.loan.findFirst({
    where: { branchId: 1, invoiceNo: 50001n },
  });
  if (!existingLoan && gold && chainSub && chainItem) {
    const loanDate = new Date();
    loanDate.setHours(0, 0, 0, 0);
    const renewalDate = new Date(loanDate);
    renewalDate.setMonth(renewalDate.getMonth() + 12);

    await prisma.loan.create({
      data: {
        customerId: customer.id,
        invoiceNo: 50001n,
        loanDate,
        loanCondition: 2,
        loanCustomerType: 1,
        commodityTypeId: gold.id,
        netWeightGold: 8.5,
        loanAmount: 10000,
        loanAmountWords: 'Ten thousand Rupees only',
        interest: 2.5,
        renewalDate,
        branchId: 1,
        createdBy: 1n,
        updatedBy: 1n,
        items: {
          create: [
            {
              itemId: chainItem.id,
              subCategoryId: chainSub.id,
              purityId: 1,
              noOfItems: 1,
              netWeight: 8.5,
            },
          ],
        },
      },
    });
  }
}

async function seedUsers() {
  const hash = await bcrypt.hash('admin123', 10);
  await prisma.user.upsert({
    where: { email: 'admin@pawn.local' },
    update: {},
    create: {
      email: 'admin@pawn.local',
      passwordHash: hash,
      name: 'Super Admin',
      role: 'SUPER_ADMIN',
      preferredLanguage: 'en',
    },
  });
  const mgrHash = await bcrypt.hash('manager123', 10);
  await prisma.user.upsert({
    where: { email: 'manager@pawn.local' },
    update: {},
    create: {
      email: 'manager@pawn.local',
      passwordHash: mgrHash,
      name: 'Branch Manager',
      role: 'BRANCH_MANAGER',
      branchId: 1,
      preferredLanguage: 'ta',
    },
  });
  const mgr2Hash = await bcrypt.hash('manager123', 10);
  await prisma.user.upsert({
    where: { email: 'manager2@pawn.local' },
    update: {},
    create: {
      email: 'manager2@pawn.local',
      passwordHash: mgr2Hash,
      name: 'North Branch Manager',
      role: 'BRANCH_MANAGER',
      branchId: 2,
      preferredLanguage: 'en',
    },
  });
}

async function seedGlAccounts() {
  const accounts = DEFAULT_GL_ACCOUNTS;
  for (const branchId of [1, 2]) {
    for (const a of accounts) {
      await prisma.glAccount.upsert({
        where: { branchId_code: { branchId, code: a.code } },
        update: {},
        create: { branchId, ...a },
      });
    }
  }
}

async function seedNotificationTemplates() {
  const templates = DEFAULT_NOTIFICATION_TEMPLATES;
  for (const t of templates) {
    await prisma.notificationTemplate.upsert({
      where: { tenantId_key: { tenantId: requireTenantId(), key: t.key } },
      update: {},
      create: { ...t },
    });
  }
}

/** The first shop. Migration 1_multi_tenancy creates it for existing databases. */
async function ensureDefaultTenant() {
  return basePrisma.tenant.upsert({
    where: { slug: 'default' },
    update: {},
    create: { name: 'Default shop', slug: 'default' },
  });
}

async function seedTenant() {
  await seedOrganization();
  await seedBranch();
  const commodityMasters = await seedCommodityMasters(prisma);
  await refreshCommodityIdCache();
  await seedMasters(commodityMasters);
  await seedUsers();
  await seedGlAccounts();
  await seedNotificationTemplates();
  await seedCustomersAndLoan(commodityMasters);
}

async function main() {
  const tenant = await ensureDefaultTenant();
  await runWithTenant(tenant.id, seedTenant);
  console.log('Seed completed (admin@pawn.local / admin123)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => basePrisma.$disconnect());
