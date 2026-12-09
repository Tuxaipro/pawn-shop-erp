import { hashMpin, mpinProblem, normalizeMobile } from './login-credentials.js';
import { seedCommodityMasters } from './commodity-masters.js';
import { ensureGlAccounts } from './gl-posting.js';
import { refreshCommodityIdCache } from './interest.js';
import { seedInterestSlabsForBranch } from './interest-slabs.js';
import { basePrisma, prisma } from './prisma.js';
import { invalidateTenantBranches, invalidateTenantStatus } from './tenant-cache.js';
import { runWithTenant } from './tenant-context.js';
import { AppError } from '../shared/errors.js';
import { DEFAULT_TEMPLATES } from '../modules/notifications/templates.js';

// The chart of accounts lives in gl-accounts.ts; re-exported for the seed scripts.
export { DEFAULT_GL_ACCOUNTS } from './gl-accounts.js';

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
  /** Owner's sign-in mobile number (any common format; stored as 10 digits). */
  ownerMobile: string;
  /** Plain 6-digit MPIN (CLI) or a bcrypt hash made by the control plane at signup. */
  ownerMpin?: string;
  ownerMpinHash?: string;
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
  const ownerMobile = normalizeMobile(input.ownerMobile);
  if (!ownerMobile) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a valid 10-digit mobile number for the owner');
  if (input.ownerMpinHash) {
    if (!/^\$2[aby]\$\d{2}\$/.test(input.ownerMpinHash)) throw new AppError(422, 'VALIDATION_ERROR', 'Invalid MPIN hash');
  } else {
    const problem = mpinProblem(input.ownerMpin ?? '');
    if (problem) throw new AppError(422, 'VALIDATION_ERROR', problem);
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
  const mpinHash = input.ownerMpinHash ?? (await hashMpin(input.ownerMpin!));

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

    await ensureGlAccounts(branch.id);
    for (const t of DEFAULT_NOTIFICATION_TEMPLATES) {
      await prisma.notificationTemplate.upsert({
        where: { tenantId_key: { tenantId, key: t.key } },
        update: {},
        create: { ...t },
      });
    }

    const owner = await prisma.user.create({
      data: { mobileNo: ownerMobile, mpinHash, name: input.ownerName, role: 'SUPER_ADMIN', preferredLanguage: input.language === 'ta' ? 'ta' : 'en' },
    });
    return { branchId: branch.id, ownerId: owner.id };
  });

  await basePrisma.tenant.update({ where: { id: tenantId }, data: { status: 'active' } });
  invalidateTenantStatus(tenantId);
  invalidateTenantBranches(tenantId);
  return { tenantId, slug, ...result };
}
