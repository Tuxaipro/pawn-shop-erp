import { Router } from 'express';
import { z } from 'zod';
import { changeSubscription, ensurePayLink, entitlementFor, planPrice, renewMandate } from '../billing/billing.service.js';
import { periodPrice, yearlySaving, type Cycle } from '../billing/pricing.js';
import { signLinkToken } from '../lib/auth.js';
import { iso } from '../lib/dates.js';
import { env } from '../lib/env.js';
import { AppError } from '../lib/errors.js';
import { requireInternalSignature } from '../lib/internal-auth.js';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';

/** Called by the shop ERP (signed with CONTROL_PLANE_SECRET). */
export const erpRouter = Router();
erpRouter.use(requireInternalSignature);

async function client(slug: string) {
  const c = await prisma.client.findUnique({ where: { slug }, include: { plan: true } });
  if (!c) throw new AppError(404, 'NOT_FOUND', 'Shop not found in billing');
  return c;
}

erpRouter.get('/tenants/:slug/entitlements', async (req, res, next) => {
  try {
    sendSuccess(res, entitlementFor(await client(String(req.params.slug))));
  } catch (e) {
    next(e);
  }
});

/** The owner's Subscription & billing page. */
erpRouter.get('/tenants/:slug/billing', async (req, res, next) => {
  try {
    const c = await client(String(req.params.slug));
    const receipts = await prisma.receipt.findMany({ where: { clientId: c.id, status: { not: 'cancelled' } }, orderBy: { id: 'desc' }, take: 24 });
    const usage = await prisma.usageSnapshot.findFirst({ where: { clientId: c.id }, orderBy: { takenOn: 'desc' } });
    const plans = await prisma.plan.findMany({ where: { isCurrent: true }, orderBy: { sortOrder: 'asc' } });
    const charge = c.plan ? periodPrice(planPrice(c.plan), c.branches, c.cycle as Cycle) : null;
    const open = receipts.find((r) => r.status === 'failed' || r.status === 'notice_sent');
    sendSuccess(res, {
      status: c.status,
      plan: c.plan ? { code: c.plan.code, name: c.plan.name, includedBranches: c.plan.includedBranches, extraBranchPrice: c.plan.extraBranchPrice, maxBranches: c.plan.maxBranches, maxStaff: c.plan.maxStaff } : null,
      cycle: c.cycle,
      branches: c.branches,
      charge,
      nextCharge: charge ? charge.amount + c.pendingAdjustment : null,
      nextChargeOn: iso(c.nextChargeOn),
      yearly: c.plan && c.cycle === 'monthly' ? yearlySaving(planPrice(c.plan), c.branches) : null,
      autopay: { gateway: c.gateway, status: c.mandateStatus, max: c.mandateMax, expiry: iso(c.mandateExpiry) },
      openReceipt: open ? { id: open.id, number: open.number, amount: open.amount, status: open.status, reason: open.failureReason, nextRetryOn: iso(open.nextRetryOn), dueOn: iso(open.dueOn) } : null,
      graceUntil: iso(c.graceUntil),
      usage: usage ? { branches: usage.branches, staff: usage.staff, whatsapp: usage.whatsapp, openLoans: usage.openLoans } : null,
      receipts: receipts.map((r) => ({ id: r.id, number: r.number, date: iso(r.paidAt ?? r.dueOn), description: r.description, amount: r.amount, status: r.status })),
      plans: plans.map((p) => ({ code: p.code, name: p.name, monthly: p.basePrice, includedBranches: p.includedBranches, extraBranchPrice: p.extraBranchPrice, maxBranches: p.maxBranches })),
      support: { phone: env.company.supportPhone, email: env.company.supportEmail },
    });
  } catch (e) {
    next(e);
  }
});

erpRouter.post('/tenants/:slug/pay-link', async (req, res, next) => {
  try {
    const c = await client(String(req.params.slug));
    const r = await prisma.receipt.findFirst({ where: { clientId: c.id, status: { in: ['failed', 'notice_sent', 'scheduled'] } }, orderBy: { dueOn: 'asc' } });
    if (!r) throw new AppError(409, 'NOTHING_DUE', 'Nothing is due right now');
    sendSuccess(res, await ensurePayLink(r.id));
  } catch (e) {
    next(e);
  }
});

erpRouter.post('/tenants/:slug/change', async (req, res, next) => {
  try {
    const b = z
      .object({ planCode: z.string().max(30).optional(), cycle: z.enum(['monthly', 'yearly']).optional(), branches: z.number().int().positive().max(500).optional() })
      .parse(req.body);
    const c = await client(String(req.params.slug));
    const out = await changeSubscription(c.id, b, null);
    const mandate = out.needsNewMandate ? await renewMandate(c.id) : null;
    sendSuccess(res, { adjustment: out.adjustment, nextCharge: out.nextCharge, mandateUrl: mandate?.url ?? null });
  } catch (e) {
    next(e);
  }
});

erpRouter.post('/tenants/:slug/mandate', async (req, res, next) => {
  try {
    const c = await client(String(req.params.slug));
    sendSuccess(res, await renewMandate(c.id));
  } catch (e) {
    next(e);
  }
});

erpRouter.get('/tenants/:slug/receipts/:id/link', async (req, res, next) => {
  try {
    const c = await client(String(req.params.slug));
    const r = await prisma.receipt.findFirst({ where: { id: Number(req.params.id), clientId: c.id, status: { in: ['paid', 'refunded'] } } });
    if (!r) throw new AppError(404, 'NOT_FOUND', 'Receipt not found');
    sendSuccess(res, { url: `${env.publicSiteUrl}/v1/receipts/${r.id}/pdf?t=${signLinkToken({ receiptId: r.id })}` });
  } catch (e) {
    next(e);
  }
});
