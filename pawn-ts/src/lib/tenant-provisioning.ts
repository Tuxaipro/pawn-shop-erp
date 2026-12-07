import bcrypt from 'bcryptjs';
import { seedCommodityMasters } from './commodity-masters.js';
import { refreshCommodityIdCache } from './interest.js';
import { seedInterestSlabsForBranch } from './interest-slabs.js';
import { basePrisma, prisma } from './prisma.js';
import { invalidateTenantBranches, invalidateTenantStatus } from './tenant-cache.js';
import { runWithTenant } from './tenant-context.js';
import { AppError } from '../shared/errors.js';
import { DEFAULT_TEMPLATES } from '../modules/notifications/templates.js';

export const DEFAULT_GL_ACCOUNTS = [
  { code: '1000', nameEn: 'Cash', nameTa: 'பணம்', accountType: 'asset' },
  { code: '1010', nameEn: 'UPI Receipts (Bank)', nameTa: 'UPI வரவு (வங்கி)', accountType: 'asset' },
  { code: '1100', nameEn: 'Loans Receivable', nameTa: 'கடன் பெறத்தக்கது', accountType: 'asset' },
  { code: '2100', nameEn: 'Customer Payable', nameTa: 'வாடிக்கையாளர் செலுத்தவேண்டியது', accountType: 'liability' },
  { code: '3000', nameEn: 'Owner Capital', nameTa: 'உரிமையாளர் மூலதனம்', accountType: 'equity' },
  { code: '4000', nameEn: 'Interest Income', nameTa: 'வட்டி வருமானம்', accountType: 'income' },
  { code: '4100', nameEn: 'Penalties Income', nameTa: 'அபராத வருமானம்', accountType: 'income' },
  { code: '4200', nameEn: 'Auction Charges Income', nameTa: 'விற்பனை கட்டண வருமானம்', accountType: 'income' },
  { code: '5000', nameEn: 'Interest Expense', nameTa: 'வட்டி செலவு', accountType: 'expense' },
] as const;

/** WhatsApp message templates every new shop starts with (drafts until approved by Meta). */
export const DEFAULT_NOTIFICATION_TEMPLATES = DEFAULT_TEMPLATES.map((t) => ({
  key: t.key,
  channel: 'whatsapp',
  bodyEn: t.bodyEn,
  bodyTa: t.bodyTa,
  waTemplateName: t.waTemplateName,
  waCategory: t.waCategory,
  paramOrder: t.paramOrder,
}));

export interface ProvisionTenantInput {
  shopName: string;
  /** Short unique id, e.g. "sri-lakshmi-bankers". */
  slug: string;
  ownerName: string;
  ownerEmail: string;
  /** Plain password (CLI) or a bcrypt hash made by the control plane at signup. */
  ownerPassword?: string;
  ownerPasswordHash?: string;
  branchName?: string;
  /** Receipt language from the shop's state (ta, ml, kn, te, hi or en). */
  language?: string;
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/;

/**
 * Creates a ready-to-use shop: tenant, settings, first branch, commodity masters, interest
 * slabs, GL accounts, message templates and the owner's login.
 *
 * The tenant stays in status "provisioning" until every step has finished, so a failure
 * part-way never leaves a shop that people can sign in to. If a tenant with this slug
 * exists but has no users yet (e.g. the empty "default" shop on a fresh on-premise
 * install), it is filled in instead of creating a new one.
 */
export async function provisionTenant(input: ProvisionTenantInput) {
  const slug = input.slug.trim().toLowerCase();
  if (!SLUG_RE.test(slug)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Shop id must be 3-60 lowercase letters, digits or hyphens');
  }
  if (input.ownerPasswordHash ? !/^\$2[aby]\$\d{2}\$/.test(input.ownerPasswordHash) : (input.ownerPassword ?? '').length < 8) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Password must be at least 8 characters');
  }
  const email = input.ownerEmail.trim().toLowerCase();
  if (await basePrisma.user.findUnique({ where: { email } })) {
    throw new AppError(409, 'DUPLICATE_EMAIL', 'Email already registered');
  }

  let tenant = await basePrisma.tenant.findUnique({ where: { slug } });
  if (tenant) {
    const users = await basePrisma.user.count({ where: { tenantId: tenant.id } });
    if (users > 0) throw new AppError(409, 'DUPLICATE_SLUG', 'This shop id is already taken');
    tenant = await basePrisma.tenant.update({
      where: { id: tenant.id },
      data: { name: input.shopName, status: 'provisioning' },
    });
  } else {
    tenant = await basePrisma.tenant.create({
      data: { name: input.shopName, slug, status: 'provisioning' },
    });
  }
  const tenantId = tenant.id;
  const passwordHash = input.ownerPasswordHash ?? (await bcrypt.hash(input.ownerPassword!, 10));

  const result = await runWithTenant(tenantId, async () => {
    await prisma.organizationSettings.upsert({
      where: { tenantId },
      update: { companyName: input.shopName, ...(input.language ? { receiptLanguage: input.language } : {}) },
      create: { companyName: input.shopName, ...(input.language ? { receiptLanguage: input.language } : {}) },
    });

    const branch =
      (await prisma.branch.findFirst({ orderBy: { id: 'asc' } })) ??
      (await prisma.branch.create({ data: { code: 'MAIN', name: input.branchName ?? 'Main' } }));

    await seedCommodityMasters(prisma);
    await refreshCommodityIdCache();
    await seedInterestSlabsForBranch(branch.id);

    for (const a of DEFAULT_GL_ACCOUNTS) {
      await prisma.glAccount.upsert({
        where: { branchId_code: { branchId: branch.id, code: a.code } },
        update: {},
        create: { branchId: branch.id, ...a },
      });
    }
    for (const t of DEFAULT_NOTIFICATION_TEMPLATES) {
      await prisma.notificationTemplate.upsert({
        where: { tenantId_key: { tenantId, key: t.key } },
        update: {},
        create: { ...t },
      });
    }

    const owner = await prisma.user.create({
      data: { email, passwordHash, name: input.ownerName, role: 'SUPER_ADMIN', preferredLanguage: input.language === 'ta' ? 'ta' : 'en' },
    });
    return { branchId: branch.id, ownerId: owner.id };
  });

  await basePrisma.tenant.update({ where: { id: tenantId }, data: { status: 'active' } });
  invalidateTenantStatus(tenantId);
  invalidateTenantBranches(tenantId);
  return { tenantId, slug, ...result };
}
