import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  activateClient,
  changeSubscription,
  chargeReceipt,
  ensurePayLink,
  entitlementFor,
  planPrice,
  pushEntitlements,
  recordManualPayment,
  renewMandate,
} from '../billing/billing.service.js';
import { periodPrice, type Cycle } from '../billing/pricing.js';
import { audit } from '../lib/audit.js';
import { can, requireAdmin } from '../lib/auth.js';
import { encryptField } from '../lib/crypto.js';
import { addDays, iso, todayIST } from '../lib/dates.js';
import { env } from '../lib/env.js';
import { erp, handoffUrl } from '../lib/erp-client.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { sendOwnerWhatsApp, OWNER_TEMPLATES } from '../lib/whatsapp.js';
import { generateMpin, hashMpin, mpinProblem, normalizeMobile } from '../lib/mpin.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

const id = (v: unknown) => z.coerce.number().int().positive().parse(v);
const me = (req: { admin?: { sub: number } }) => req.admin!.sub;

function monthlyValue(c: { cycle: string; branches: number; plan: Parameters<typeof planPrice>[0] | null }) {
  if (!c.plan) return 0;
  const p = periodPrice(planPrice(c.plan), c.branches, c.cycle as Cycle).amount;
  return c.cycle === 'yearly' ? Math.round(p / 12) : p;
}

// ─── overview ──────────────────────────────────────────────────────────────

adminRouter.get('/overview', async (_req, res, next) => {
  try {
    const today = todayIST();
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const [clients, upcoming, failed, newLeads, migrations, signups, paidFirst, pending, yearly] = await Promise.all([
      prisma.client.findMany({ where: { status: { in: ['active', 'past_due', 'read_only'] } }, include: { plan: true } }),
      prisma.receipt.findMany({ where: { status: { in: ['notice_sent', 'scheduled'] }, kind: 'renewal', dueOn: { lte: addDays(today, 7) } }, include: { client: true } }),
      prisma.receipt.findMany({ where: { status: 'failed', kind: { not: 'first' } }, include: { client: true }, orderBy: { dueOn: 'desc' }, take: 20 }),
      prisma.lead.findMany({ where: { stage: 'new' }, orderBy: { createdAt: 'desc' }, take: 10 }),
      prisma.migration.groupBy({ by: ['stage'], _count: true }),
      prisma.client.count({ where: { createdAt: { gte: monthStart } } }),
      prisma.receipt.count({ where: { kind: 'first', status: 'paid', paidAt: { gte: monthStart } } }),
      prisma.client.count({ where: { status: 'pending_payment' } }),
      prisma.client.count({ where: { createdAt: { gte: monthStart }, cycle: 'yearly', status: { not: 'pending_payment' } } }),
    ]);
    const mrr = clients.reduce((s, c) => s + monthlyValue(c), 0);
    sendSuccess(res, {
      activeClients: clients.filter((c) => c.status !== 'read_only').length,
      readOnly: clients.filter((c) => c.status === 'read_only').length,
      newThisMonth: clients.filter((c) => c.activatedAt && c.activatedAt >= monthStart).length,
      mrr,
      debitsNext7Days: { amount: upcoming.reduce((s, r) => s + r.amount, 0), count: upcoming.length },
      failedDebits: failed.map((r) => ({ receiptId: r.id, clientId: r.clientId, shop: r.client.shopName, amount: r.amount, reason: r.failureReason, nextRetryOn: iso(r.nextRetryOn), mandateStatus: r.client.mandateStatus })),
      newLeads: newLeads.map((l) => ({ id: l.id, name: l.name, shop: l.shopName, state: l.state, branches: l.branches, bestTime: l.bestTime, mobile: l.mobile })),
      migrations: Object.fromEntries(migrations.map((m) => [m.stage, m._count])),
      signups: { signedUp: signups, paid: paidFirst, pendingPayment: pending, yearly },
    });
  } catch (e) {
    next(e);
  }
});

// ─── CRM & demos ───────────────────────────────────────────────────────────

const STAGES = ['new', 'contacted', 'demo_scheduled', 'demo_done', 'won', 'lost'] as const;
const leadBody = z.object({
  name: z.string().trim().min(2).max(120),
  shopName: z.string().trim().min(2).max(200),
  mobile: z.string().trim().min(10).max(15),
  state: z.string().max(40).optional(),
  branches: z.coerce.number().int().positive().max(500).default(1),
  source: z.enum(['website', 'whatsapp', 'phone', 'referral', 'other']).default('phone'),
  ownerId: z.number().int().positive().nullable().optional(),
  bestTime: z.string().max(40).optional(),
  nextAction: z.string().max(200).optional(),
  nextActionOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  demoAt: z.string().datetime({ offset: true }).nullable().optional(),
  expectedPlan: z.string().max(30).optional(),
  message: z.string().max(2000).optional(),
});

function leadData(b: Partial<z.infer<typeof leadBody>>) {
  return {
    ...b,
    nextActionOn: b.nextActionOn === undefined ? undefined : b.nextActionOn ? new Date(`${b.nextActionOn}T00:00:00Z`) : null,
    demoAt: b.demoAt === undefined ? undefined : b.demoAt ? new Date(b.demoAt) : null,
  };
}

adminRouter.get('/leads', can('crm'), async (req, res, next) => {
  try {
    const q = z.object({ period: z.enum(['month', 'last_month', 'year', 'all']).default('all'), q: z.string().max(100).optional() }).parse(req.query);
    const today = todayIST();
    const from =
      q.period === 'month'
        ? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
        : q.period === 'last_month'
          ? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1))
          : q.period === 'year'
            ? new Date(Date.UTC(today.getUTCFullYear(), 0, 1))
            : null;
    const to = q.period === 'last_month' ? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)) : null;
    const where: Prisma.LeadWhereInput = {
      ...(from ? { createdAt: { gte: from, ...(to ? { lt: to } : {}) } } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { shopName: { contains: q.q, mode: 'insensitive' } }, { mobile: { contains: q.q } }] } : {}),
    };
    const [leads, plans] = await Promise.all([
      prisma.lead.findMany({ where, include: { owner: { select: { id: true, name: true } }, client: { select: { id: true, status: true } } }, orderBy: { updatedAt: 'desc' } }),
      prisma.plan.findMany({ where: { isCurrent: true } }),
    ]);
    const value = (l: (typeof leads)[number]) => {
      const p = plans.find((x) => x.code === l.expectedPlan) ?? plans.find((x) => (x.maxBranches ?? 999) >= l.branches);
      return p ? periodPrice(planPrice(p), Math.min(l.branches, p.maxBranches ?? l.branches), 'monthly').amount : 0;
    };
    const items = leads.map((l) => ({
      ...l,
      monthlyValue: value(l),
      nextActionOn: iso(l.nextActionOn),
    }));
    const count = (s: string[]) => leads.filter((l) => s.includes(l.stage)).length;
    const funnel = {
      requests: leads.length,
      contacted: count(['contacted', 'demo_scheduled', 'demo_done', 'won']),
      demoDone: count(['demo_done', 'won']),
      signedUp: leads.filter((l) => l.client).length,
      paid: leads.filter((l) => l.client && l.client.status !== 'pending_payment').length,
    };
    const bySource = ['website', 'whatsapp', 'phone', 'referral', 'other'].map((source) => {
      const ls = leads.filter((l) => l.source === source);
      const paid = ls.filter((l) => l.client && l.client.status !== 'pending_payment').length;
      return { source, requests: ls.length, demos: ls.filter((l) => ['demo_done', 'won'].includes(l.stage)).length, paid };
    });
    const open = items.filter((l) => !['won', 'lost'].includes(l.stage));
    // Follow-ups due today (any period) and why leads were lost this month.
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const [due, lost] = await Promise.all([
      prisma.lead.findMany({
        where: { stage: { notIn: ['won', 'lost'] }, nextActionOn: { lte: today } },
        include: { activities: { orderBy: { createdAt: 'desc' }, take: 1 } },
        orderBy: { nextActionOn: 'asc' },
        take: 20,
      }),
      prisma.lead.groupBy({ by: ['lostReason'], where: { stage: 'lost', stageChangedAt: { gte: monthStart } }, _count: { _all: true } }),
    ]);
    const followUps = due.map((l) => ({
      id: l.id,
      name: l.name,
      shopName: l.shopName,
      mobile: l.mobile,
      nextAction: l.nextAction,
      nextActionOn: iso(l.nextActionOn),
      lastContact: l.activities[0] ? { kind: l.activities[0].kind, text: l.activities[0].text, at: l.activities[0].createdAt } : null,
    }));
    const lostReasons = lost
      .map((r) => ({ reason: r.lostReason ?? 'Not given', count: r._count._all }))
      .sort((a, b) => b.count - a.count);
    sendSuccess(res, { items, funnel, bySource, pipelineValue: open.reduce((s, l) => s + l.monthlyValue, 0), openLeads: open.length, followUps, lostReasons });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/leads', can('crm'), async (req, res, next) => {
  try {
    const b = leadBody.parse(req.body);
    const lead = await prisma.lead.create({ data: leadData(b) as Prisma.LeadUncheckedCreateInput });
    await prisma.leadActivity.create({ data: { leadId: lead.id, adminId: me(req), kind: 'note', text: 'Lead added' } });
    await audit(me(req), 'LEAD_CREATED', 'lead', lead.id);
    sendSuccess(res, lead, 201);
  } catch (e) {
    next(e);
  }
});

adminRouter.get('/leads/:id', can('crm'), async (req, res, next) => {
  try {
    const lead = await prisma.lead.findUnique({
      where: { id: id(req.params.id) },
      include: { activities: { orderBy: { createdAt: 'desc' } }, owner: { select: { id: true, name: true } }, client: true },
    });
    if (!lead) throw new AppError(404, 'NOT_FOUND', 'Lead not found');
    sendSuccess(res, lead);
  } catch (e) {
    next(e);
  }
});

adminRouter.put('/leads/:id', can('crm'), async (req, res, next) => {
  try {
    const b = leadBody.partial().extend({ stage: z.enum(STAGES).optional(), lostReason: z.string().max(200).optional() }).parse(req.body);
    const before = await prisma.lead.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    if (b.stage === 'lost' && !b.lostReason && !before.lostReason) throw new AppError(422, 'VALIDATION_ERROR', 'Say why the lead was lost');
    const lead = await prisma.lead.update({
      where: { id: before.id },
      data: { ...(leadData(b) as Prisma.LeadUncheckedUpdateInput), ...(b.stage && b.stage !== before.stage ? { stageChangedAt: new Date() } : {}) },
    });
    if (b.stage && b.stage !== before.stage) {
      await prisma.leadActivity.create({ data: { leadId: lead.id, adminId: me(req), kind: 'stage', text: `${before.stage} → ${b.stage}${b.lostReason ? ` (${b.lostReason})` : ''}` } });
      await audit(me(req), 'LEAD_STAGE', 'lead', lead.id, { from: before.stage, to: b.stage });
    }
    sendSuccess(res, lead);
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/leads/:id/activities', can('crm'), async (req, res, next) => {
  try {
    const b = z.object({ kind: z.enum(['note', 'call', 'whatsapp', 'demo']), text: z.string().trim().min(1).max(1000) }).parse(req.body);
    const leadId = id(req.params.id);
    const a = await prisma.leadActivity.create({ data: { leadId, adminId: me(req), ...b } });
    await prisma.lead.update({ where: { id: leadId }, data: { updatedAt: new Date() } });
    sendSuccess(res, a, 201);
  } catch (e) {
    next(e);
  }
});

// ─── clients ───────────────────────────────────────────────────────────────

adminRouter.get('/clients', can('clients.read'), async (req, res, next) => {
  try {
    const q = z.object({ status: z.string().max(20).optional(), q: z.string().max(100).optional() }).parse(req.query);
    const where: Prisma.ClientWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ shopName: { contains: q.q, mode: 'insensitive' } }, { ownerName: { contains: q.q, mode: 'insensitive' } }, { mobile: { contains: q.q } }, { slug: { contains: q.q } }] } : {}),
    };
    const [rows, counts] = await Promise.all([
      prisma.client.findMany({
        where,
        include: { plan: true, receipts: { where: { status: { in: ['notice_sent', 'scheduled', 'failed', 'charging'] } }, orderBy: { dueOn: 'asc' }, take: 1 } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.client.groupBy({ by: ['status'], _count: true }),
    ]);
    sendSuccess(res, {
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      items: rows.map((c) => ({
        id: c.id,
        slug: c.slug,
        shopName: c.shopName,
        ownerName: c.ownerName,
        state: c.state,
        plan: c.plan?.name ?? null,
        branches: c.branches,
        cycle: c.cycle,
        status: c.status,
        mandateStatus: c.mandateStatus,
        nextChargeOn: iso(c.nextChargeOn),
        nextCharge: c.plan ? periodPrice(planPrice(c.plan), c.branches, c.cycle as Cycle).amount + c.pendingAdjustment : null,
        openReceipt: c.receipts[0] ? { id: c.receipts[0].id, status: c.receipts[0].status, amount: c.receipts[0].amount } : null,
        createdAt: c.createdAt,
      })),
    });
  } catch (e) {
    next(e);
  }
});

adminRouter.get('/clients/:id', can('clients.read'), async (req, res, next) => {
  try {
    const c = await prisma.client.findUnique({
      where: { id: id(req.params.id) },
      include: {
        plan: true,
        receipts: { orderBy: { id: 'desc' }, take: 50 },
        migrations: { orderBy: { id: 'desc' } },
        usage: { orderBy: { takenOn: 'desc' }, take: 1 },
        lead: { select: { id: true, source: true } },
      },
    });
    if (!c) throw new AppError(404, 'NOT_FOUND', 'Client not found');
    const { passwordHash: _p, mpinHash: _m, email: _e, signupToken: _s, ...rest } = c;
    const charge = c.plan ? periodPrice(planPrice(c.plan), c.branches, c.cycle as Cycle) : null;
    sendSuccess(res, {
      ...rest,
      shopUrl: env.erpAppUrl(c.slug),
      charge,
      nextCharge: charge ? charge.amount + c.pendingAdjustment : null,
      nextChargeOn: iso(c.nextChargeOn),
      periodStart: iso(c.periodStart),
      mandateExpiry: iso(c.mandateExpiry),
      graceUntil: iso(c.graceUntil),
      receipts: c.receipts.map((r) => ({ ...r, dueOn: iso(r.dueOn), nextRetryOn: iso(r.nextRetryOn) })),
    });
  } catch (e) {
    next(e);
  }
});

adminRouter.put('/clients/:id', can('clients.write'), async (req, res, next) => {
  try {
    const b = z
      .object({
        shopName: z.string().trim().min(2).max(200).optional(),
        ownerName: z.string().trim().min(2).max(200).optional(),
        gstin: z.string().trim().max(15).nullable().optional(),
        notes: z.string().max(5000).optional(),
        addons: z.object({ features: z.array(z.string().max(30)).max(20) }).nullable().optional(),
        creditBalance: z.number().int().min(0).max(1_000_000).optional(),
      })
      .parse(req.body);
    const c = await prisma.client.update({ where: { id: id(req.params.id) }, data: { ...b, addons: b.addons === null ? Prisma.DbNull : b.addons } });
    if (b.addons !== undefined) await pushEntitlements(c.id);
    await audit(me(req), 'CLIENT_UPDATED', 'client', c.id, b);
    sendSuccess(res, { id: c.id });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/clients/:id/change', can('clients.write'), async (req, res, next) => {
  try {
    const b = z
      .object({ planCode: z.string().max(30).optional(), cycle: z.enum(['monthly', 'yearly']).optional(), branches: z.number().int().positive().max(500).optional() })
      .parse(req.body);
    const out = await changeSubscription(id(req.params.id), b, me(req));
    sendSuccess(res, { adjustment: out.adjustment, nextCharge: out.nextCharge, needsNewMandate: out.needsNewMandate });
  } catch (e) {
    next(e);
  }
});

const STATUS_ACTIONS = { suspend: 'suspended', reactivate: 'active', read_only: 'read_only', cancel: 'cancelled' } as const;

adminRouter.post('/clients/:id/status', can('clients.write'), async (req, res, next) => {
  try {
    const b = z.object({ action: z.enum(['suspend', 'reactivate', 'read_only', 'cancel']), reason: z.string().trim().min(3).max(300) }).parse(req.body);
    const c = await prisma.client.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    if (c.status === 'pending_payment') throw new AppError(409, 'NOT_ACTIVE', 'This signup has not paid yet');
    await prisma.client.update({ where: { id: c.id }, data: { status: STATUS_ACTIONS[b.action], ...(b.action === 'reactivate' ? { graceUntil: null } : {}) } });
    await pushEntitlements(c.id);
    await audit(me(req), `CLIENT_${b.action.toUpperCase()}`, 'client', c.id, { reason: b.reason });
    sendSuccess(res, { status: STATUS_ACTIONS[b.action] });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/clients/:id/provision', can('clients.write'), async (req, res, next) => {
  try {
    const c = await activateClient(id(req.params.id));
    sendSuccess(res, { status: c.status });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/clients/:id/sync', can('clients.read'), async (req, res, next) => {
  try {
    const c = await prisma.client.findUniqueOrThrow({ where: { id: id(req.params.id) }, include: { plan: true } });
    if (!c.erpTenantId) throw new AppError(409, 'NOT_PROVISIONED', 'The shop is not created yet');
    const [usage] = await Promise.all([erp.usage(c.slug), erp.pushEntitlements(c.slug, entitlementFor(c))]);
    sendSuccess(res, usage);
  } catch (e) {
    next(e);
  }
});

/** Support "login as client": always with a reason, logged here and in the shop's own audit log. */
adminRouter.post('/clients/:id/login-as', can('clients.login_as'), async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().trim().min(5).max(300) }).parse(req.body);
    const c = await prisma.client.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    if (!c.erpTenantId) throw new AppError(409, 'NOT_PROVISIONED', 'The shop is not created yet');
    const { code } = await erp.loginLink(c.slug, 'support', `${req.admin!.name} (Cyberzio)`, reason);
    await audit(me(req), 'LOGIN_AS_CLIENT', 'client', c.id, { reason });
    sendSuccess(res, { url: handoffUrl(c.slug, code) });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/clients/:id/charge-now', can('billing'), async (req, res, next) => {
  try {
    const c = await prisma.client.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    const r = await prisma.receipt.findFirst({ where: { clientId: c.id, status: { in: ['failed', 'notice_sent'] } }, orderBy: { dueOn: 'asc' } });
    if (!r) throw new AppError(409, 'NOTHING_DUE', 'Nothing is due');
    if (r.status === 'notice_sent' && (!r.noticeSentAt || Date.now() - r.noticeSentAt.getTime() < 24 * 3_600_000)) {
      throw new AppError(409, 'NOTICE_PERIOD', 'The pre-debit notice went out less than 24 hours ago (RBI e-mandate rule). Send a pay link instead.');
    }
    const out = await chargeReceipt(r.id);
    await audit(me(req), 'CHARGE_NOW', 'receipt', r.id, out);
    sendSuccess(res, out);
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/clients/:id/pay-link', can('billing'), async (req, res, next) => {
  try {
    const c = await prisma.client.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    const r = await prisma.receipt.findFirst({ where: { clientId: c.id, status: { in: ['failed', 'notice_sent', 'scheduled'] } }, orderBy: { dueOn: 'asc' } });
    if (!r) throw new AppError(409, 'NOTHING_DUE', 'Nothing is due');
    const link = await ensurePayLink(r.id);
    await sendOwnerWhatsApp(c.mobile, OWNER_TEMPLATES.paymentFailed, [`₹${r.amount.toLocaleString('en-IN')}`, link.url]);
    await audit(me(req), 'PAY_LINK_SENT', 'receipt', r.id);
    sendSuccess(res, link);
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/clients/:id/mandate-link', can('billing'), async (req, res, next) => {
  try {
    const c = await prisma.client.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    const out = await renewMandate(c.id);
    await sendOwnerWhatsApp(c.mobile, OWNER_TEMPLATES.mandateRevoked, [out.url]);
    await audit(me(req), 'MANDATE_LINK_SENT', 'client', c.id);
    sendSuccess(res, out);
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/receipts/:id/manual-payment', can('billing'), async (req, res, next) => {
  try {
    const { note } = z.object({ note: z.string().trim().min(3).max(200) }).parse(req.body);
    await recordManualPayment(id(req.params.id), me(req), note);
    sendSuccess(res, { ok: true });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/receipts/:id/cancel', can('billing'), async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().trim().min(3).max(200) }).parse(req.body);
    const r = await prisma.receipt.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    if (r.status === 'paid') throw new AppError(409, 'ALREADY_PAID', 'A paid receipt is refunded at the gateway, then marked refunded');
    await prisma.receipt.update({ where: { id: r.id }, data: { status: 'cancelled', failureReason: reason } });
    await audit(me(req), 'RECEIPT_CANCELLED', 'receipt', r.id, { reason });
    sendSuccess(res, { ok: true });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/receipts/:id/refunded', can('billing'), async (req, res, next) => {
  try {
    const { note } = z.object({ note: z.string().trim().min(3).max(200) }).parse(req.body);
    const r = await prisma.receipt.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    if (r.status !== 'paid') throw new AppError(409, 'NOT_PAID', 'Only a paid receipt can be refunded');
    await prisma.receipt.update({ where: { id: r.id }, data: { status: 'refunded', failureReason: note } });
    await audit(me(req), 'RECEIPT_REFUNDED', 'receipt', r.id, { note });
    sendSuccess(res, { ok: true });
  } catch (e) {
    next(e);
  }
});

// ─── plans & features ──────────────────────────────────────────────────────

export const FEATURE_CATALOGUE = [
  { key: 'whatsapp', label: 'WhatsApp messages' },
  { key: 'upi', label: 'UPI QR collection' },
  { key: 'portal', label: 'Customer portal' },
  { key: 'repledge', label: 'Bank re-pledge' },
  { key: 'auctions', label: 'Auctions' },
  { key: 'vault', label: 'Vault & stock' },
  { key: 'gl', label: 'Accounts (general ledger)' },
  { key: 'investments', label: 'Investments' },
  { key: 'approvals', label: 'Manager approvals' },
  { key: 'registers', label: 'State registers' },
  { key: 'gst', label: 'GST invoice & Tally export' },
  { key: 'api', label: 'API access' },
];

adminRouter.get('/plans', can('clients.read'), async (_req, res, next) => {
  try {
    const plans = await prisma.plan.findMany({ where: { isCurrent: true }, orderBy: { sortOrder: 'asc' } });
    const counts = await prisma.client.groupBy({ by: ['planId'], _count: true, where: { status: { in: ['active', 'past_due', 'read_only'] } } });
    sendSuccess(res, {
      features: FEATURE_CATALOGUE,
      plans: plans.map((p) => ({ ...p, clients: counts.find((c) => c.planId === p.id)?._count ?? 0, yearly: periodPrice(planPrice(p), p.includedBranches, 'yearly').amount })),
    });
  } catch (e) {
    next(e);
  }
});

/** Saving a plan makes a new version for new signups; existing clients keep theirs until moved. */
adminRouter.post('/plans/:code/versions', can('plans'), async (req, res, next) => {
  try {
    const b = z
      .object({
        name: z.string().trim().min(2).max(60),
        basePrice: z.number().int().min(0),
        includedBranches: z.number().int().min(1),
        extraBranchPrice: z.number().int().min(0),
        maxBranches: z.number().int().min(1).nullable(),
        maxStaff: z.number().int().min(1).nullable(),
        yearlyMonths: z.number().int().min(1).max(12),
        yearlyPrice: z.number().int().min(0).nullable(),
        trialDays: z.number().int().min(0).max(60),
        setupFee: z.number().int().min(0),
        features: z.array(z.enum(FEATURE_CATALOGUE.map((f) => f.key) as [string, ...string[]])),
      })
      .parse(req.body);
    const code = String(req.params.code);
    const current = await prisma.plan.findFirst({ where: { code, isCurrent: true }, orderBy: { version: 'desc' } });
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Plan not found');
    const plan = await prisma.$transaction(async (tx) => {
      await tx.plan.updateMany({ where: { code }, data: { isCurrent: false } });
      return tx.plan.create({ data: { ...b, code, version: current.version + 1, sortOrder: current.sortOrder, isCurrent: true } });
    });
    await audit(me(req), 'PLAN_VERSION', 'plan', plan.id, { code, version: plan.version });
    sendSuccess(res, plan, 201);
  } catch (e) {
    next(e);
  }
});

/** Move a client to the current version of their plan (price changes apply from the next period). */
adminRouter.post('/clients/:id/move-to-current-plan', can('plans'), async (req, res, next) => {
  try {
    const c = await prisma.client.findUniqueOrThrow({ where: { id: id(req.params.id) }, include: { plan: true } });
    if (!c.plan) throw new AppError(409, 'NO_PLAN', 'No plan');
    const cur = await prisma.plan.findFirstOrThrow({ where: { code: c.plan.code, isCurrent: true } });
    await prisma.client.update({ where: { id: c.id }, data: { planId: cur.id } });
    await pushEntitlements(c.id);
    await audit(me(req), 'CLIENT_PLAN_MOVED', 'client', c.id, { to: cur.version });
    sendSuccess(res, { version: cur.version });
  } catch (e) {
    next(e);
  }
});

// ─── billing & gateways ────────────────────────────────────────────────────

adminRouter.get('/billing', can('billing'), async (_req, res, next) => {
  try {
    const today = todayIST();
    const [configs, mandates, upcoming, failed, recent] = await Promise.all([
      prisma.gatewayConfig.findMany(),
      prisma.client.groupBy({ by: ['gateway'], _count: true, where: { mandateStatus: 'active' } }),
      prisma.receipt.findMany({ where: { status: { in: ['notice_sent', 'scheduled', 'charging'] }, dueOn: { lte: addDays(today, 7) } }, include: { client: true }, orderBy: { dueOn: 'asc' } }),
      prisma.receipt.findMany({ where: { status: 'failed' }, include: { client: true }, orderBy: { dueOn: 'desc' } }),
      prisma.receipt.findMany({ where: { status: 'paid' }, include: { client: true }, orderBy: { paidAt: 'desc' }, take: 20 }),
    ]);
    const shape = (r: (typeof upcoming)[number]) => ({
      id: r.id,
      number: r.number,
      clientId: r.clientId,
      shop: r.client.shopName,
      amount: r.amount,
      status: r.status,
      dueOn: iso(r.dueOn),
      noticeSentAt: r.noticeSentAt,
      gateway: r.gateway ?? r.client.gateway,
      method: r.method,
      attempts: r.attempts,
      nextRetryOn: iso(r.nextRetryOn),
      reason: r.failureReason,
      mandateStatus: r.client.mandateStatus,
      paidAt: r.paidAt,
      kind: r.kind,
    });
    sendSuccess(res, {
      gateways: ['razorpay', 'cashfree'].map((g) => {
        const c = configs.find((x) => x.gateway === g);
        return {
          gateway: g,
          enabled: c?.enabled ?? false,
          isDefault: c?.isDefault ?? false,
          environment: c?.environment ?? 'test',
          keyId: c?.keyId ? `${c.keyId.slice(0, 8)}••••${c.keyId.slice(-4)}` : null,
          hasSecret: !!c?.keySecretEnc,
          hasWebhookSecret: !!c?.webhookSecretEnc,
          lastWebhookAt: c?.lastWebhookAt ?? null,
          activeMandates: mandates.find((m) => m.gateway === g)?._count ?? 0,
          webhookUrl: `${env.publicSiteUrl}/v1/webhooks/${g}`,
        };
      }),
      mock: env.gatewayMock,
      perDebitLimit: env.perDebitLimit,
      upcoming: upcoming.map(shape),
      failed: failed.map(shape),
      recent: recent.map(shape),
    });
  } catch (e) {
    next(e);
  }
});

adminRouter.put('/gateways/:gateway', can('gateways'), async (req, res, next) => {
  try {
    const gateway = z.enum(['razorpay', 'cashfree']).parse(req.params.gateway);
    const b = z
      .object({
        enabled: z.boolean().optional(),
        isDefault: z.boolean().optional(),
        environment: z.enum(['test', 'live']).optional(),
        keyId: z.string().trim().max(120).optional(),
        keySecret: z.string().trim().max(200).optional(),
        webhookSecret: z.string().trim().max(200).optional(),
      })
      .parse(req.body);
    const data = {
      ...(b.enabled !== undefined ? { enabled: b.enabled } : {}),
      ...(b.isDefault !== undefined ? { isDefault: b.isDefault } : {}),
      ...(b.environment ? { environment: b.environment } : {}),
      ...(b.keyId ? { keyId: b.keyId } : {}),
      ...(b.keySecret ? { keySecretEnc: encryptField(b.keySecret) } : {}),
      ...(b.webhookSecret ? { webhookSecretEnc: encryptField(b.webhookSecret) } : {}),
    };
    const row = await prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.gatewayConfig.updateMany({ where: { gateway: { not: gateway } }, data: { isDefault: false } });
      return tx.gatewayConfig.upsert({ where: { gateway }, update: data, create: { gateway, ...data } });
    });
    if (row.enabled && (!row.keyId || !row.keySecretEnc)) {
      await prisma.gatewayConfig.update({ where: { gateway }, data: { enabled: false } });
      throw new AppError(422, 'VALIDATION_ERROR', 'Enter the key id and secret before switching the gateway on');
    }
    await audit(me(req), 'GATEWAY_UPDATED', 'gateway', gateway, { enabled: row.enabled, isDefault: row.isDefault, environment: row.environment, keysChanged: !!(b.keyId || b.keySecret || b.webhookSecret) });
    sendSuccess(res, { gateway, enabled: row.enabled, isDefault: row.isDefault });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/receipts/:id/retry', can('billing'), async (req, res, next) => {
  try {
    const r = await prisma.receipt.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    if (r.status !== 'failed') throw new AppError(409, 'NOT_FAILED', 'Only a failed debit can be retried');
    const out = await chargeReceipt(r.id);
    await audit(me(req), 'RETRY_DEBIT', 'receipt', r.id, out);
    sendSuccess(res, out);
  } catch (e) {
    next(e);
  }
});

// ─── migrations ────────────────────────────────────────────────────────────

adminRouter.get('/migrations', can('migrations'), async (_req, res, next) => {
  try {
    const rows = await prisma.migration.findMany({ include: { client: { select: { id: true, shopName: true, cycle: true } } }, orderBy: { updatedAt: 'desc' } });
    const team = await prisma.adminUser.findMany({ select: { id: true, name: true } });
    sendSuccess(res, rows.map((m) => ({ ...m, dueOn: iso(m.dueOn), ownerName: team.find((t) => t.id === m.ownerId)?.name ?? null })));
  } catch (e) {
    next(e);
  }
});

adminRouter.put('/migrations/:id', can('migrations'), async (req, res, next) => {
  try {
    const b = z
      .object({
        stage: z.enum(['waiting_payment', 'waiting_data', 'trial_import', 'owner_signoff', 'completed', 'cancelled']).optional(),
        ownerId: z.number().int().positive().nullable().optional(),
        dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        reconciliation: z.string().max(500).optional(),
        notes: z.string().max(5000).optional(),
        trialRun: z.boolean().optional(),
      })
      .parse(req.body);
    const m0 = await prisma.migration.findUniqueOrThrow({ where: { id: id(req.params.id) } });
    const m = await prisma.migration.update({
      where: { id: m0.id },
      data: {
        stage: b.stage,
        ownerId: b.ownerId,
        dueOn: b.dueOn === undefined ? undefined : b.dueOn ? new Date(`${b.dueOn}T00:00:00Z`) : null,
        reconciliation: b.reconciliation,
        notes: b.notes,
        ...(b.trialRun ? { trialRuns: { increment: 1 } } : {}),
        ...(b.stage === 'completed' && m0.stage !== 'completed' ? { signedOffAt: new Date() } : {}),
      },
    });
    await audit(me(req), 'MIGRATION_UPDATED', 'migration', m.id, b);
    sendSuccess(res, m);
  } catch (e) {
    next(e);
  }
});

// ─── team ──────────────────────────────────────────────────────────────────

adminRouter.get('/team', can('clients.read'), async (req, res, next) => {
  try {
    const users = await prisma.adminUser.findMany({ orderBy: { id: 'asc' } });
    const canSeeAudit = req.admin!.role === 'owner';
    const actions = canSeeAudit
      ? await prisma.adminAudit.findMany({ include: { admin: { select: { name: true } } }, orderBy: { id: 'desc' }, take: 50 })
      : [];
    sendSuccess(res, {
      users: users.map((u) => ({ id: u.id, name: u.name, mobile: u.mobile, role: u.role, totpEnabled: u.totpEnabled, isActive: u.isActive, lastActiveAt: u.lastActiveAt, canSignIn: !!u.mobile && !!u.mpinHash })),
      audit: actions.map((a) => ({ id: a.id, at: a.createdAt, who: a.admin?.name ?? 'System', action: a.action, entity: a.entity, entityId: a.entityId, details: a.details })),
    });
  } catch (e) {
    next(e);
  }
});

/** MPIN for a new member or a reset: the owner's choice or a random one; returned once, stored as a hash. */
async function chosenMpin(raw: string | undefined) {
  const mpin = raw?.trim() || generateMpin();
  const problem = mpinProblem(mpin);
  if (problem) throw new AppError(422, 'VALIDATION_ERROR', problem);
  return { mpin, mpinHash: await hashMpin(mpin) };
}

adminRouter.post('/team', can('team'), async (req, res, next) => {
  try {
    const b = z
      .object({
        name: z.string().trim().min(2).max(120),
        mobile: z.string().max(20),
        role: z.enum(['owner', 'sales', 'support', 'finance']),
        mpin: z.string().max(10).optional(),
      })
      .parse(req.body);
    const mobile = normalizeMobile(b.mobile);
    if (!mobile) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a 10-digit mobile number');
    if (await prisma.adminUser.findUnique({ where: { mobile } })) throw new AppError(409, 'DUPLICATE_MOBILE', 'This mobile number is already in the team');
    const { mpin, mpinHash } = await chosenMpin(b.mpin);
    const u = await prisma.adminUser.create({ data: { name: b.name, mobile, role: b.role, mpinHash } });
    await audit(me(req), 'ADMIN_ADDED', 'admin_user', u.id, { role: b.role });
    // Shown once on the owner's screen; they hand it over in person or by phone.
    sendSuccess(res, { id: u.id, mobile, mpin }, 201);
  } catch (e) {
    next(e);
  }
});

/** The owner sets a new MPIN for a member (forgotten MPIN, or a member from before MPIN sign-in). */
adminRouter.post('/team/:id/mpin', can('team'), async (req, res, next) => {
  try {
    const b = z.object({ mpin: z.string().max(10).optional(), mobile: z.string().max(20).optional() }).parse(req.body);
    const targetId = id(req.params.id);
    const u = await prisma.adminUser.findUniqueOrThrow({ where: { id: targetId } });
    let mobile = u.mobile;
    if (b.mobile) {
      mobile = normalizeMobile(b.mobile);
      if (!mobile) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a 10-digit mobile number');
      const other = await prisma.adminUser.findUnique({ where: { mobile } });
      if (other && other.id !== u.id) throw new AppError(409, 'DUPLICATE_MOBILE', 'This mobile number is already in the team');
    }
    if (!mobile) throw new AppError(422, 'VALIDATION_ERROR', 'Enter the member\'s mobile number');
    const { mpin, mpinHash } = await chosenMpin(b.mpin);
    await prisma.adminUser.update({ where: { id: u.id }, data: { mobile, mpinHash, mpinFailed: 0, mpinLockedUntil: null } });
    await audit(me(req), 'ADMIN_MPIN_RESET', 'admin_user', u.id);
    sendSuccess(res, { id: u.id, mobile, mpin });
  } catch (e) {
    next(e);
  }
});

adminRouter.put('/team/:id', can('team'), async (req, res, next) => {
  try {
    const b = z.object({ role: z.enum(['owner', 'sales', 'support', 'finance']).optional(), isActive: z.boolean().optional() }).parse(req.body);
    const targetId = id(req.params.id);
    if (targetId === me(req) && (b.isActive === false || (b.role && b.role !== 'owner'))) {
      throw new AppError(409, 'SELF', 'You cannot remove your own owner access');
    }
    await prisma.adminUser.update({ where: { id: targetId }, data: b });
    await audit(me(req), 'ADMIN_UPDATED', 'admin_user', targetId, b);
    sendSuccess(res, { ok: true });
  } catch (e) {
    next(e);
  }
});
