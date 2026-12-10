import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { activateClient, handleGatewayEvent, ownerLoginUrl, quote, startFirstPayment } from '../billing/billing.service.js';
import { mockGateway, type WebhookEvent } from '../billing/gateway.js';
import { migrationFee, periodPrice } from '../billing/pricing.js';
import { audit } from '../lib/audit.js';
import { env } from '../lib/env.js';
import { erp } from '../lib/erp-client.js';
import { AppError } from '../lib/errors.js';
import { hashMpin, mpinProblem, normalizeMobile } from '../lib/mpin.js';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { OWNER_TEMPLATES, sendOwnerWhatsApp } from '../lib/whatsapp.js';
import { planPrice } from '../billing/billing.service.js';

/** Landing page, signup, sign-in lookup and demo requests (no login). */
export const publicRouter = Router();

const hits = new Map<string, { n: number; at: number }>();
function limit(max: number, windowMs: number) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = `${req.path}|${req.ip}`;
    const h = hits.get(key);
    const now = Date.now();
    if (!h || now - h.at > windowMs) hits.set(key, { n: 1, at: now });
    else if (++h.n > max) return next(new AppError(429, 'RATE_LIMITED', 'Too many tries. Please wait a few minutes.'));
    next();
  };
}

const STATES = ['Tamil Nadu', 'Kerala', 'Karnataka', 'Andhra Pradesh', 'Telangana', 'Puducherry', 'Other'] as const;
const STATE_LANGUAGE: Record<string, string> = {
  'Tamil Nadu': 'ta',
  Puducherry: 'ta',
  Kerala: 'ml',
  Karnataka: 'kn',
  'Andhra Pradesh': 'te',
  Telangana: 'te',
};

export { normalizeMobile };

export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return s.length >= 3 ? s : `shop-${s || randomBytes(2).toString('hex')}`;
}

const otpHash = (mobile: string, code: string) =>
  createHash('sha256').update(`${process.env.ADMIN_JWT_SECRET ?? 'dev'}|${mobile}|${code}`).digest('hex');

// ─── plans for the pricing table ───────────────────────────────────────────

publicRouter.get('/plans', async (_req, res, next) => {
  try {
    const plans = await prisma.plan.findMany({ where: { isCurrent: true }, orderBy: { sortOrder: 'asc' } });
    sendSuccess(
      res,
      plans.map((p) => ({
        code: p.code,
        name: p.name,
        monthly: p.basePrice,
        yearly: periodPrice(planPrice(p), p.includedBranches, 'yearly').amount,
        includedBranches: p.includedBranches,
        extraBranchPrice: p.extraBranchPrice,
        maxBranches: p.maxBranches,
        maxStaff: p.maxStaff,
        features: p.features,
        trialDays: p.trialDays,
      }))
    );
  } catch (e) {
    next(e);
  }
});

publicRouter.get('/contact', (_req, res) => {
  sendSuccess(res, {
    phone: env.company.supportPhone,
    company: env.company.name,
    address: env.company.address,
    grievanceOfficer: env.company.grievanceOfficer,
  });
});

/** Version of the terms, privacy and refund pages; change it when their wording changes. */
const TERMS_VERSION = '2026-12-10';

// ─── demo request → CRM ────────────────────────────────────────────────────

publicRouter.post('/demo', limit(5, 3_600_000), async (req, res, next) => {
  try {
    const b = z
      .object({
        name: z.string().trim().min(2).max(120),
        shopName: z.string().trim().min(2).max(200),
        mobile: z.string().max(20),
        state: z.string().max(40).optional(),
        branches: z.coerce.number().int().positive().max(200).default(1),
        bestTime: z.string().max(40).optional(),
        message: z.string().max(1000).optional(),
      })
      .parse(req.body);
    const mobile = normalizeMobile(b.mobile);
    if (!mobile) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a 10-digit mobile number');
    const lead = await prisma.lead.create({
      data: { name: b.name, shopName: b.shopName, mobile, state: b.state, branches: b.branches, bestTime: b.bestTime, message: b.message, source: 'website' },
    });
    // The team sees new requests in CRM & demos (stage "new").
    sendSuccess(res, { id: lead.id }, 201);
  } catch (e) {
    next(e);
  }
});

// ─── signup ────────────────────────────────────────────────────────────────

publicRouter.post('/signup/otp', limit(10, 3_600_000), async (req, res, next) => {
  try {
    const mobile = normalizeMobile(z.object({ mobile: z.string().max(20) }).parse(req.body).mobile);
    if (!mobile) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a 10-digit mobile number');
    const recent = await prisma.otpCode.count({ where: { mobile, createdAt: { gte: new Date(Date.now() - 15 * 60_000) } } });
    if (recent >= 3) throw new AppError(429, 'TOO_MANY_CODES', 'Too many codes. Try again in 15 minutes.');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await prisma.otpCode.create({ data: { mobile, purpose: 'signup', codeHash: otpHash(mobile, code), expiresAt: new Date(Date.now() + 10 * 60_000) } });
    await sendOwnerWhatsApp(mobile, OWNER_TEMPLATES.otp, [code]);
    sendSuccess(res, { sent: true });
  } catch (e) {
    next(e);
  }
});

async function checkOtp(mobile: string, code: string) {
  const since = new Date(Date.now() - 15 * 60_000);
  const rows = await prisma.otpCode.findMany({ where: { mobile, createdAt: { gte: since } }, orderBy: { id: 'desc' } });
  if (rows.reduce((s, r) => s + r.attempts, 0) >= 5) throw new AppError(429, 'LOCKED', 'Too many wrong codes. Try again in 15 minutes.');
  const live = rows.find((r) => !r.usedAt && r.expiresAt > new Date());
  if (!live) throw new AppError(401, 'CODE_EXPIRED', 'The code expired. Ask for a new one.');
  if (live.codeHash !== otpHash(mobile, code)) {
    await prisma.otpCode.update({ where: { id: live.id }, data: { attempts: { increment: 1 } } });
    throw new AppError(401, 'WRONG_CODE', 'Wrong code');
  }
  await prisma.otpCode.update({ where: { id: live.id }, data: { usedAt: new Date() } });
}

async function freeSlug(base: string) {
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? base : `${base.slice(0, 36)}-${i + 1}`;
    const taken = await prisma.client.findUnique({ where: { slug } });
    if (taken) continue;
    const a = await erp.availability(slug).catch(() => ({ slugFree: true }));
    if (a.slugFree) return slug;
  }
  return `${base.slice(0, 30)}-${randomBytes(3).toString('hex')}`;
}

publicRouter.post('/signup', limit(10, 3_600_000), async (req, res, next) => {
  try {
    const b = z
      .object({
        ownerName: z.string().trim().min(2).max(200),
        shopName: z.string().trim().min(2).max(200),
        mobile: z.string().max(20),
        otp: z.string().regex(/^\d{6}$/),
        mpin: z.string().max(10),
        mpinConfirm: z.string().max(10).optional(),
        state: z.enum(STATES),
        branches: z.coerce.number().int().positive().max(200).default(1),
        acceptTerms: z.boolean().optional(),
      })
      .parse(req.body);
    if (b.acceptTerms !== true) {
      throw new AppError(422, 'TERMS_NOT_ACCEPTED', 'Please agree to the Terms of Service, Privacy Policy and Refund Policy to continue');
    }
    const mobile = normalizeMobile(b.mobile);
    if (!mobile) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a 10-digit mobile number');
    const problem = mpinProblem(b.mpin);
    if (problem) throw new AppError(422, 'VALIDATION_ERROR', problem);
    if (b.mpinConfirm !== undefined && b.mpinConfirm !== b.mpin) throw new AppError(422, 'VALIDATION_ERROR', 'The two MPINs do not match');
    await checkOtp(mobile, b.otp);

    const existing = await prisma.client.findUnique({ where: { mobile } });
    if (existing && existing.status !== 'pending_payment') {
      throw new AppError(409, 'ALREADY_REGISTERED', 'This mobile number already has a shop. Please sign in.', { signIn: true });
    }
    // bcrypt (cost 10) of the MPIN; only the hash goes to the shop ERP when the shop is created.
    const mpinHash = await hashMpin(b.mpin);
    const signupToken = randomBytes(24).toString('base64url');
    const data = {
      ownerName: b.ownerName,
      shopName: b.shopName,
      state: b.state,
      language: STATE_LANGUAGE[b.state] ?? 'en',
      branches: b.branches,
      mpinHash,
      signupToken,
      termsAcceptedAt: new Date(),
      termsVersion: TERMS_VERSION,
    };
    const client = existing
      ? await prisma.client.update({ where: { id: existing.id }, data })
      : await prisma.client.create({ data: { ...data, mobile, slug: await freeSlug(slugify(b.shopName)) } });
    // A website demo lead with this number becomes this client.
    const lead = await prisma.lead.findFirst({ where: { mobile, client: null }, orderBy: { id: 'desc' } });
    if (lead && !client.leadId) {
      await prisma.client.update({ where: { id: client.id }, data: { leadId: lead.id } });
      await prisma.lead.update({ where: { id: lead.id }, data: { stage: lead.stage === 'won' ? 'won' : 'demo_done' } });
    }
    sendSuccess(res, { token: signupToken, slug: client.slug }, 201);
  } catch (e) {
    next(e);
  }
});

async function bySignupToken(token: string) {
  const c = await prisma.client.findUnique({ where: { signupToken: token }, include: { plan: true } });
  if (!c) throw new AppError(404, 'NOT_FOUND', 'Signup not found. Please start again.');
  return c;
}

const planBody = z.object({
  planCode: z.string().max(30),
  cycle: z.enum(['monthly', 'yearly']),
  branches: z.coerce.number().int().positive().max(200),
  migration: z.enum(['none', 'excel', 'other_software', 'legacy_dump', 'cyberzio_legacy']).default('none'),
});

publicRouter.post('/quote', async (req, res, next) => {
  try {
    const b = planBody.parse(req.body);
    sendSuccess(res, await quote(b.planCode, b.cycle, b.branches, b.migration));
  } catch (e) {
    next(e);
  }
});

publicRouter.post('/signup/:token/plan', async (req, res, next) => {
  try {
    const c = await bySignupToken(String(req.params.token));
    if (c.status !== 'pending_payment') throw new AppError(409, 'ALREADY_PAID', 'Already paid');
    const b = planBody.parse(req.body);
    const q = await quote(b.planCode, b.cycle, b.branches, b.migration);
    const plan = await prisma.plan.findFirstOrThrow({ where: { code: b.planCode, isCurrent: true }, orderBy: { version: 'desc' } });
    await prisma.client.update({
      where: { id: c.id },
      data: { planId: plan.id, cycle: b.cycle, branches: b.branches, migrationSource: b.migration === 'none' ? null : b.migration },
    });
    await prisma.migration.deleteMany({ where: { clientId: c.id, stage: 'waiting_payment' } });
    if (b.migration !== 'none') {
      await prisma.migration.create({
        data: { clientId: c.id, source: b.migration, fee: migrationFee(b.branches, b.cycle, b.migration), stage: 'waiting_payment' },
      });
    }
    sendSuccess(res, q);
  } catch (e) {
    next(e);
  }
});

publicRouter.post('/signup/:token/pay', limit(20, 3_600_000), async (req, res, next) => {
  try {
    const c = await bySignupToken(String(req.params.token));
    if (c.status !== 'pending_payment') throw new AppError(409, 'ALREADY_PAID', 'Already paid');
    if (!c.planId) throw new AppError(422, 'VALIDATION_ERROR', 'Choose a plan first');
    const a = await erp.availability(c.slug);
    if (!a.slugFree) {
      // Taken in the shop system since signup: pick another shop address.
      const slug = await freeSlug(slugify(c.shopName));
      await prisma.client.update({ where: { id: c.id }, data: { slug } });
      c.slug = slug;
    }
    const returnUrl = `${env.publicSiteUrl}/signup?done=${encodeURIComponent(String(req.params.token))}`;
    const out = await startFirstPayment(c, returnUrl);
    await audit(null, 'SIGNUP_PAY', 'client', c.id, { receipt: out.receipt.number, amount: out.receipt.amount, autopay: out.autopay });
    sendSuccess(res, { redirectUrl: out.redirectUrl, amount: out.receipt.amount, autopay: out.autopay });
  } catch (e) {
    next(e);
  }
});

/** Polled by the "setting up your shop" page. Never trusts the browser redirect: only the webhook marks it paid. */
publicRouter.get('/signup/:token/status', async (req, res, next) => {
  try {
    const c = await bySignupToken(String(req.params.token));
    const first = await prisma.receipt.findFirst({ where: { clientId: c.id, kind: 'first' }, orderBy: { id: 'desc' } });
    const out: Record<string, unknown> = {
      status: c.status,
      shopName: c.shopName,
      slug: c.slug,
      payment: first ? { status: first.status, amount: first.amount, reason: first.failureReason } : null,
      plan: c.plan ? { code: c.plan.code, name: c.plan.name } : null,
      cycle: c.cycle,
      branches: c.branches,
      ownerName: c.ownerName,
      mobile: c.mobile,
      state: c.state,
    };
    if (c.status === 'active' && c.erpTenantId) {
      out.loginUrl = await ownerLoginUrl(c).catch(() => env.erpAppUrl(c.slug));
      out.shopUrl = env.erpAppUrl(c.slug);
    }
    sendSuccess(res, out);
  } catch (e) {
    next(e);
  }
});

// ─── sign in: find the shop's address by the owner's mobile ───────────────

publicRouter.post('/signin', limit(20, 3_600_000), async (req, res, next) => {
  try {
    const b = z.object({ mobile: z.string().max(20).optional(), identifier: z.string().max(20).optional() }).parse(req.body);
    const mobile = normalizeMobile(b.mobile ?? b.identifier ?? '');
    if (!mobile) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a 10-digit mobile number');
    const c = await prisma.client.findUnique({ where: { mobile } });
    if (!c || !['active', 'past_due', 'read_only'].includes(c.status)) {
      if (c?.status === 'pending_payment') {
        return sendSuccess(res, { found: false, resumeUrl: `${env.publicSiteUrl}/signup?resume=${c.signupToken}` });
      }
      return sendSuccess(res, { found: false });
    }
    sendSuccess(res, { found: true, shopName: c.shopName, url: env.erpAppUrl(c.slug) });
  } catch (e) {
    next(e);
  }
});

// ─── mock gateway (local development only) ─────────────────────────────────

publicRouter.post('/mock-gateway', async (req, res, next) => {
  try {
    if (!env.gatewayMock) throw new AppError(404, 'NOT_FOUND', 'Not found');
    const b = z
      .object({ action: z.enum(['approve', 'decline']), mandate: z.string().optional(), receipt: z.string(), amount: z.coerce.number().optional() })
      .parse(req.body);
    const id = randomBytes(6).toString('hex');
    const events: WebhookEvent[] =
      b.action === 'approve'
        ? [
            ...(b.mandate ? [{ eventId: `m-${id}`, type: 'mock.mandate', kind: 'mandate_active' as const, mandateId: b.mandate }] : []),
            { eventId: `p-${id}`, type: 'mock.payment', kind: 'payment_success', receiptNumber: b.receipt, gatewayRef: `mock_pay_${id}`, mandateId: b.mandate },
          ]
        : [{ eventId: `f-${id}`, type: 'mock.payment', kind: 'payment_failed', receiptNumber: b.receipt, reason: 'Declined in the UPI app (mock)' }];
    for (const ev of events) await handleGatewayEvent(mockGateway.name, ev);
    sendSuccess(res, { ok: true });
  } catch (e) {
    next(e);
  }
});

// Not exported for routing; used by the admin "retry provisioning" action.
export { activateClient };
