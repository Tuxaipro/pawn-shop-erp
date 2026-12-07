import { Router } from 'express';
import { z } from 'zod';
import { applyEntitlements, type SignedEntitlements } from '../../lib/entitlements.js';
import { requireInternalSignature } from '../../lib/internal-auth.js';
import { basePrisma } from '../../lib/prisma.js';
import { provisionTenant } from '../../lib/tenant-provisioning.js';
import { AppError } from '../../shared/errors.js';
import { sendSuccess } from '../../shared/response.js';
import { createHandoff } from '../auth/auth.service.js';

/**
 * Called only by the control plane (admin app), signed with CONTROL_PLANE_SECRET.
 * No user login; never exposed to the browser.
 */
export const internalRouter = Router();
internalRouter.use(requireInternalSignature);

async function tenantBySlug(slug: string) {
  const t = await basePrisma.tenant.findUnique({ where: { slug } });
  if (!t) throw new AppError(404, 'NOT_FOUND', 'Shop not found');
  return t;
}

/** Before taking a signup payment: is the shop id and the owner's email still free? */
internalRouter.post('/availability', async (req, res, next) => {
  try {
    const body = z.object({ slug: z.string().max(60), email: z.string().max(200) }).parse(req.body);
    const [tenant, user] = await Promise.all([
      basePrisma.tenant.findUnique({ where: { slug: body.slug.toLowerCase() }, select: { id: true } }),
      basePrisma.user.findUnique({ where: { email: body.email.trim().toLowerCase() }, select: { id: true } }),
    ]);
    sendSuccess(res, { slugFree: !tenant, emailFree: !user });
  } catch (e) {
    next(e);
  }
});

internalRouter.post('/tenants', async (req, res, next) => {
  try {
    const body = z
      .object({
        shopName: z.string().trim().min(2).max(200),
        slug: z.string().trim().min(3).max(60),
        ownerName: z.string().trim().min(2).max(200),
        ownerEmail: z.string().trim().email(),
        ownerPasswordHash: z.string().min(50).max(100),
        branchName: z.string().trim().max(100).optional(),
        language: z.enum(['en', 'ta', 'ml', 'kn', 'te', 'hi']).optional(),
        entitlements: z.object({ payload: z.any(), signature: z.string() }).optional(),
      })
      .parse(req.body);
    const out = await provisionTenant(body);
    if (body.entitlements) await applyEntitlements(out.slug, body.entitlements as SignedEntitlements);
    sendSuccess(res, { tenantId: out.tenantId, slug: out.slug }, 201);
  } catch (e) {
    next(e);
  }
});

internalRouter.put('/tenants/:slug/entitlements', async (req, res, next) => {
  try {
    sendSuccess(res, await applyEntitlements(req.params.slug, req.body as SignedEntitlements));
  } catch (e) {
    next(e);
  }
});

internalRouter.get('/tenants/:slug/usage', async (req, res, next) => {
  try {
    const t = await tenantBySlug(req.params.slug);
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const [branches, staff, openLoans, customers, whatsapp, upi] = await Promise.all([
      basePrisma.branch.count({ where: { tenantId: t.id, isActive: true } }),
      basePrisma.user.count({ where: { tenantId: t.id, isActive: true } }),
      basePrisma.loan.count({ where: { tenantId: t.id, isSettled: 0 } }),
      basePrisma.customer.count({ where: { tenantId: t.id, isDeleted: false } }),
      basePrisma.notification.count({
        where: { tenantId: t.id, channel: 'whatsapp', status: { in: ['sent', 'delivered', 'read'] }, createdOn: { gte: monthStart } },
      }),
      basePrisma.paymentIntent.count({ where: { tenantId: t.id, status: 'confirmed', confirmedAt: { gte: monthStart } } }),
    ]);
    sendSuccess(res, { status: t.status, branches, staff, openLoans, customers, whatsappThisMonth: whatsapp, upiThisMonth: upi });
  } catch (e) {
    next(e);
  }
});

internalRouter.post('/tenants/:slug/login-link', async (req, res, next) => {
  try {
    const body = z
      .object({
        purpose: z.enum(['owner_first_login', 'support']),
        actor: z.string().max(120).optional(),
        reason: z.string().max(300).optional(),
      })
      .parse(req.body);
    const t = await tenantBySlug(req.params.slug);
    sendSuccess(res, await createHandoff({ tenantId: t.id, ...body }));
  } catch (e) {
    next(e);
  }
});
