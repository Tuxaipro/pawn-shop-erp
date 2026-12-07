import { Prisma, type Client, type Plan, type Receipt } from '@prisma/client';
import { audit } from '../lib/audit.js';
import { addDays, addMonths, daysBetween, iso, todayIST } from '../lib/dates.js';
import { emails, sendEmail } from '../lib/email.js';
import { env } from '../lib/env.js';
import { erp, handoffUrl } from '../lib/erp-client.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { receiptPdf } from '../lib/receipt-pdf.js';
import { signPayload } from '../lib/signing.js';
import { OWNER_TEMPLATES, sendOwnerWhatsApp } from '../lib/whatsapp.js';
import { defaultGateway, getGateway, type Payer, type WebhookEvent } from './gateway.js';
import {
  canChargeOnMandate,
  firstPayment,
  GRACE_DAYS,
  mandateMax,
  migrationFee,
  nextRetryOffset,
  periodPrice,
  prorateBranchChange,
  PricingError,
  type Cycle,
  type Line,
  type MigrationSource,
  type PlanPrice,
} from './pricing.js';

type ClientWithPlan = Client & { plan: Plan | null };

export function planPrice(p: Plan): PlanPrice & { setupFee: number } {
  return {
    code: p.code,
    name: p.name,
    basePrice: p.basePrice,
    includedBranches: p.includedBranches,
    extraBranchPrice: p.extraBranchPrice,
    maxBranches: p.maxBranches,
    yearlyMonths: p.yearlyMonths,
    yearlyPrice: p.yearlyPrice,
    setupFee: p.setupFee,
  };
}

function pricingError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PricingError) throw new AppError(422, 'VALIDATION_ERROR', e.message);
    throw e;
  }
}

export async function currentPlan(code: string) {
  const p = await prisma.plan.findFirst({ where: { code, isCurrent: true }, orderBy: { version: 'desc' } });
  if (!p) throw new AppError(404, 'NOT_FOUND', 'Plan not found');
  return p;
}

const payer = (c: Client): Payer => ({ clientId: c.id, name: c.ownerName, email: c.email, mobile: c.mobile });

export async function nextReceiptNumber(now = new Date()) {
  const year = todayIST(now).getUTCFullYear();
  const key = `receipt-${year}`;
  const row = await prisma.counter.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `PR-${year}-${String(row.value).padStart(4, '0')}`;
}

function periodEnd(start: Date, cycle: string) {
  return addMonths(start, cycle === 'yearly' ? 12 : 1);
}

// ─── entitlements ──────────────────────────────────────────────────────────

/** What the shop may use, signed for the ERP. Branch limit = branches paid for. */
export function entitlementFor(c: ClientWithPlan, now = new Date()) {
  const statusMap: Record<string, 'active' | 'read_only' | 'suspended' | 'cancelled'> = {
    active: 'active',
    past_due: 'active',
    provisioning: 'active',
    read_only: 'read_only',
    suspended: 'suspended',
    cancelled: 'cancelled',
    pending_payment: 'suspended',
  };
  const planFeatures = (c.plan?.features as string[] | null) ?? [];
  const addonFeatures = ((c.addons as { features?: string[] } | null)?.features ?? []) as string[];
  return signPayload({
    tenantSlug: c.slug,
    plan: c.plan?.code ?? 'none',
    status: statusMap[c.status] ?? 'suspended',
    maxBranches: c.plan?.maxBranches === null ? null : c.branches,
    maxStaff: c.plan?.maxStaff ?? null,
    features: [...new Set([...planFeatures, ...addonFeatures])].sort(),
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 48 * 3_600_000).toISOString(),
  });
}

/** Best effort: the ERP also pulls every 15 minutes. */
export async function pushEntitlements(clientId: number) {
  const c = await prisma.client.findUnique({ where: { id: clientId }, include: { plan: true } });
  if (!c?.erpTenantId) return;
  try {
    await erp.pushEntitlements(c.slug, entitlementFor(c));
  } catch (e) {
    console.warn(`[billing] entitlements push for ${c.slug} failed: ${(e as Error).message}`);
  }
}

// ─── quotes ────────────────────────────────────────────────────────────────

export async function quote(planCode: string, cycle: Cycle, branches: number, migration: MigrationSource) {
  const plan = await currentPlan(planCode);
  const pp = planPrice(plan);
  const first = pricingError(() => firstPayment(pp, branches, cycle, migration));
  const recurring = pricingError(() => periodPrice(pp, branches, cycle));
  const autopay = recurring.amount <= env.perDebitLimit;
  return {
    plan: { code: plan.code, name: plan.name, version: plan.version },
    cycle,
    branches,
    firstPayment: first,
    recurring: recurring.amount,
    migrationFee: migrationFee(branches, cycle, migration),
    autopay,
    mandateMax: autopay ? mandateMax(recurring.amount, env.perDebitLimit) : null,
    note: autopay
      ? 'Approve UPI AutoPay once; later payments are debited automatically with a notice a day before.'
      : 'This amount is above the UPI AutoPay limit, so each renewal is paid with a payment link.',
  };
}

// ─── receipts ──────────────────────────────────────────────────────────────

async function createReceipt(c: Client, input: { kind: string; description: string; lines: Line[]; dueOn: Date; periodStart?: Date; periodEnd?: Date; status?: string }) {
  const amount = input.lines.reduce((s, l) => s + l.amount, 0);
  return prisma.receipt.create({
    data: {
      number: await nextReceiptNumber(),
      clientId: c.id,
      kind: input.kind,
      description: input.description,
      lines: input.lines as unknown as Prisma.InputJsonValue,
      amount,
      dueOn: input.dueOn,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      status: input.status ?? 'scheduled',
    },
  });
}

/** Signup: first receipt and the AutoPay approval (or a one-time link above the AutoPay limit). */
export async function startFirstPayment(c: ClientWithPlan, returnUrl: string) {
  if (!c.plan) throw new AppError(422, 'VALIDATION_ERROR', 'Choose a plan first');
  const cycle = c.cycle as Cycle;
  const source = (c.migrationSource ?? 'none') as MigrationSource;
  const first = pricingError(() => firstPayment(planPrice(c.plan!), c.branches, cycle, source));
  const recurring = pricingError(() => periodPrice(planPrice(c.plan!), c.branches, cycle)).amount;

  // Reuse an open first receipt if the owner comes back to pay.
  let receipt = await prisma.receipt.findFirst({ where: { clientId: c.id, kind: 'first', status: { in: ['scheduled', 'failed', 'charging'] } } });
  if (receipt && receipt.amount !== first.amount) {
    await prisma.receipt.update({ where: { id: receipt.id }, data: { status: 'cancelled' } });
    receipt = null;
  }
  const today = todayIST();
  receipt ??= await createReceipt(c, {
    kind: 'first',
    description: `First ${cycle === 'yearly' ? 'year' : 'month'}${source !== 'none' && migrationFee(c.branches, cycle, source) ? ' + data migration' : ''} · ${c.plan.name} × ${c.branches}`,
    lines: first.lines,
    dueOn: today,
    periodStart: today,
    periodEnd: periodEnd(today, cycle),
  });

  const gatewayName = await defaultGateway();
  const gw = getGateway(gatewayName);
  const useMandate = recurring <= env.perDebitLimit && first.amount <= env.perDebitLimit;
  if (useMandate) {
    const max = mandateMax(recurring, env.perDebitLimit);
    const start = await gw.createMandate({
      payer: payer(c),
      receiptNumber: receipt.number,
      firstAmount: first.amount,
      maxAmount: max,
      expiresOn: addMonths(today, 12 * 5),
      description: `Pawn ERP ${c.plan.name} for ${c.shopName}`,
      returnUrl,
      gatewayCustomerId: c.gateway === gatewayName ? c.gatewayCustomerId : null,
    });
    await prisma.client.update({
      where: { id: c.id },
      data: {
        gateway: gatewayName,
        gatewayCustomerId: start.gatewayCustomerId ?? c.gatewayCustomerId,
        mandateId: start.mandateId ?? null,
        mandateStatus: 'pending',
        mandateMax: max,
      },
    });
    await prisma.receipt.update({
      where: { id: receipt.id },
      data: { method: start.collectsFirstPayment ? 'mandate' : 'mandate', gateway: gatewayName, status: 'charging' },
    });
    return { receipt, redirectUrl: start.redirectUrl, autopay: true };
  }
  const link = await gw.createPaymentLink({
    payer: payer(c),
    amount: first.amount,
    receiptNumber: receipt.number,
    description: `Pawn ERP ${c.plan.name} for ${c.shopName}`,
    returnUrl,
  });
  await prisma.receipt.update({
    where: { id: receipt.id },
    data: { method: 'link', gateway: gatewayName, gatewayRef: link.ref, payLinkUrl: link.url, status: 'charging' },
  });
  await prisma.client.update({ where: { id: c.id }, data: { gateway: gatewayName } });
  return { receipt, redirectUrl: link.url, autopay: false };
}

// ─── payment results ───────────────────────────────────────────────────────

async function emailReceipt(r: Receipt, c: Client) {
  const pdf = await receiptPdf({
    number: r.number,
    date: iso(r.paidAt ?? new Date())!,
    shopName: c.shopName,
    ownerName: c.ownerName,
    state: c.state,
    description: r.description,
    lines: r.lines as unknown as Line[],
    amount: r.amount,
    method: r.method === 'manual' ? 'bank transfer / cheque' : `UPI (${r.gateway ?? 'gateway'})`,
  });
  const m = emails.receipt(r.number, r.amount, r.description);
  await sendEmail({ to: c.email, ...m, attachments: [{ filename: `${r.number}.pdf`, content: pdf, contentType: 'application/pdf' }] });
}

/**
 * A receipt was paid (webhook, synchronous charge, or manual entry). Idempotent: a second
 * call for a paid receipt does nothing.
 */
export async function markPaid(receiptId: number, gatewayRef: string | undefined, method?: string) {
  const claimed = await prisma.receipt.updateMany({
    where: { id: receiptId, status: { notIn: ['paid', 'refunded', 'cancelled'] } },
    data: { status: 'paid', paidAt: new Date(), gatewayRef: gatewayRef ?? undefined, ...(method ? { method } : {}), failureReason: null, nextRetryOn: null },
  });
  if (claimed.count === 0) return;
  const r = await prisma.receipt.findUniqueOrThrow({ where: { id: receiptId } });
  let c = await prisma.client.findUniqueOrThrow({ where: { id: r.clientId }, include: { plan: true } });

  if (r.kind === 'first') {
    await prisma.migration.updateMany({ where: { clientId: c.id, stage: 'waiting_payment' }, data: { stage: 'waiting_data', feePaid: true } });
    await activateClient(c.id);
  } else if (r.kind === 'renewal' && r.periodEnd) {
    const wasRestricted = c.status === 'read_only' || c.status === 'past_due';
    c = await prisma.client.update({
      where: { id: c.id },
      data: {
        periodStart: r.periodStart,
        nextChargeOn: r.periodEnd,
        status: c.status === 'suspended' || c.status === 'cancelled' ? c.status : 'active',
        graceUntil: null,
        pendingAdjustment: 0,
      },
      include: { plan: true },
    });
    if (wasRestricted) await pushEntitlements(c.id);
  } else if (r.kind === 'migration') {
    await prisma.migration.updateMany({ where: { clientId: c.id, feePaid: false }, data: { feePaid: true, stage: 'waiting_data' } });
  }
  await emailReceipt(r, c).catch((e) => console.error('[billing] receipt email', e));
  await audit(null, 'RECEIPT_PAID', 'receipt', r.id, { number: r.number, amount: r.amount, gatewayRef });
}

export async function markFailed(receiptId: number, reason: string) {
  const r = await prisma.receipt.findUnique({ where: { id: receiptId }, include: { client: true } });
  if (!r || r.status === 'paid' || r.status === 'cancelled') return;
  const attempts = r.attempts + 1;
  const offset = nextRetryOffset(attempts);
  const base = r.dueOn;
  const nextRetryOn = offset != null ? addDays(base, offset) : null;
  await prisma.receipt.update({
    where: { id: r.id },
    data: { status: 'failed', attempts, failureReason: reason.slice(0, 300), nextRetryOn },
  });
  if (r.kind === 'first') return; // signup: the owner retries on the payment page
  const c = r.client;
  await prisma.client.update({
    where: { id: c.id },
    data: {
      status: c.status === 'active' ? 'past_due' : c.status,
      // After the last retry (due date + 7 days) the shop has GRACE_DAYS more before going read-only.
      graceUntil: nextRetryOn ? c.graceUntil : addDays(r.dueOn, 7 + GRACE_DAYS),
    },
  });
  const link = await ensurePayLink(r.id).catch(() => null);
  const m = emails.failed(r.amount, reason, iso(nextRetryOn), link?.url ?? null);
  await sendEmail({ to: c.email, ...m });
  await sendOwnerWhatsApp(c.mobile, OWNER_TEMPLATES.paymentFailed, [`₹${r.amount.toLocaleString('en-IN')}`, link?.url ?? env.erpAppUrl(c.slug)]);
  if (env.teamEmail) await sendEmail({ to: env.teamEmail, ...emails.teamFailedDebit(c.shopName, r.amount, reason) });
  await audit(null, 'RECEIPT_FAILED', 'receipt', r.id, { reason, attempts });
}

/** One-time "Pay now" link for an unpaid receipt (fallback to AutoPay). */
export async function ensurePayLink(receiptId: number) {
  const r = await prisma.receipt.findUniqueOrThrow({ where: { id: receiptId }, include: { client: true } });
  if (r.status === 'paid') throw new AppError(409, 'ALREADY_PAID', 'Already paid');
  if (r.payLinkUrl) return { url: r.payLinkUrl };
  const gwName = r.client.gateway && r.client.gateway !== 'none' ? r.client.gateway : await defaultGateway();
  const gw = getGateway(gwName);
  const link = await gw.createPaymentLink({
    payer: payer(r.client),
    amount: r.amount,
    // A link per receipt; retries of the same receipt reuse it.
    receiptNumber: r.number,
    description: r.description,
    returnUrl: env.erpAppUrl(r.client.slug),
  });
  await prisma.receipt.update({ where: { id: r.id }, data: { payLinkUrl: link.url, gateway: gwName } });
  return { url: link.url };
}

/** Webhook from a gateway: stored once by event id, then applied. */
export async function handleGatewayEvent(gateway: string, ev: WebhookEvent) {
  try {
    await prisma.gatewayEvent.create({
      data: { gateway, eventId: ev.eventId, type: ev.type, payload: JSON.parse(JSON.stringify(ev)) as Prisma.InputJsonValue },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { duplicate: true };
    throw e;
  }
  if (gateway !== 'mock') {
    await prisma.gatewayConfig.updateMany({ where: { gateway }, data: { lastWebhookAt: new Date() } });
  }
  try {
    await applyEvent(gateway, ev);
    await prisma.gatewayEvent.update({ where: { gateway_eventId: { gateway, eventId: ev.eventId } }, data: { handled: true } });
  } catch (e) {
    await prisma.gatewayEvent.update({
      where: { gateway_eventId: { gateway, eventId: ev.eventId } },
      data: { error: (e as Error).message.slice(0, 500) },
    });
    throw e;
  }
  return { duplicate: false };
}

async function clientForMandate(gateway: string, ev: WebhookEvent) {
  if (ev.mandateId) {
    const byMandate = await prisma.client.findFirst({ where: { gateway, mandateId: ev.mandateId } });
    if (byMandate) return byMandate;
  }
  if (ev.gatewayCustomerId) {
    return prisma.client.findFirst({ where: { gateway, gatewayCustomerId: ev.gatewayCustomerId }, orderBy: { id: 'desc' } });
  }
  return null;
}

async function applyEvent(gateway: string, ev: WebhookEvent) {
  switch (ev.kind) {
    case 'mandate_active': {
      const c = await clientForMandate(gateway, ev);
      if (!c) return;
      await prisma.client.update({
        where: { id: c.id },
        data: {
          mandateId: ev.mandateId ?? c.mandateId,
          mandateStatus: 'active',
          mandateMax: ev.maxAmount ? Math.round(ev.maxAmount) : c.mandateMax,
          mandateExpiry: ev.expiresOn ?? c.mandateExpiry,
        },
      });
      // Gateways that do not collect the first amount with the approval: charge it now.
      const first = await prisma.receipt.findFirst({ where: { clientId: c.id, kind: 'first', status: { in: ['charging', 'scheduled', 'failed'] } } });
      if (first && gateway === 'cashfree') await chargeReceipt(first.id);
      return;
    }
    case 'mandate_revoked': {
      const c = await clientForMandate(gateway, ev);
      if (!c) return;
      await prisma.client.update({ where: { id: c.id }, data: { mandateStatus: 'revoked' } });
      const url = `${env.erpAppUrl(c.slug)}`;
      await sendEmail({ to: c.email, ...emails.mandateRevoked(url) });
      await sendOwnerWhatsApp(c.mobile, OWNER_TEMPLATES.mandateRevoked, [url]);
      await audit(null, 'MANDATE_REVOKED', 'client', c.id, { reason: ev.reason });
      return;
    }
    case 'payment_success': {
      if (ev.mandateId) {
        // Razorpay: the first payment carries the new token.
        const c = await clientForMandate(gateway, ev);
        if (c && c.mandateStatus !== 'active') {
          await prisma.client.update({ where: { id: c.id }, data: { mandateId: ev.mandateId, mandateStatus: 'active' } });
        }
      }
      if (!ev.receiptNumber) return;
      const r = await prisma.receipt.findUnique({ where: { number: ev.receiptNumber } });
      if (r) await markPaid(r.id, ev.gatewayRef);
      return;
    }
    case 'payment_failed': {
      if (!ev.receiptNumber) return;
      const r = await prisma.receipt.findUnique({ where: { number: ev.receiptNumber } });
      if (r) await markFailed(r.id, ev.reason ?? 'Payment failed');
      return;
    }
    default:
      return;
  }
}

/** Debit one receipt on the client's mandate (or send a link when it can't go on the mandate). */
export async function chargeReceipt(receiptId: number) {
  const r = await prisma.receipt.findUniqueOrThrow({ where: { id: receiptId }, include: { client: true } });
  if (r.status === 'paid') return { status: 'paid' as const };
  const c = r.client;
  if (!c.mandateId || c.mandateStatus !== 'active' || !canChargeOnMandate(r.amount, c.mandateMax, env.perDebitLimit)) {
    const link = await ensurePayLink(r.id);
    await prisma.receipt.update({ where: { id: r.id }, data: { method: 'link', status: r.status === 'failed' ? 'failed' : 'notice_sent' } });
    return { status: 'link' as const, url: link.url };
  }
  await prisma.receipt.update({ where: { id: r.id }, data: { status: 'charging', method: 'mandate', gateway: c.gateway } });
  const gw = getGateway(c.gateway);
  try {
    const res = await gw.chargeMandate({
      payer: payer(c),
      mandateId: c.mandateId,
      gatewayCustomerId: c.gatewayCustomerId,
      amount: r.amount,
      receiptNumber: r.number,
      description: r.description,
    });
    if (res.gatewayRef) await prisma.receipt.update({ where: { id: r.id }, data: { gatewayRef: res.gatewayRef } });
    if (res.status === 'success') await markPaid(r.id, res.gatewayRef);
    if (res.status === 'failed') await markFailed(r.id, res.reason ?? 'Debit failed');
    return { status: res.status };
  } catch (e) {
    await markFailed(r.id, (e as Error).message);
    return { status: 'failed' as const };
  }
}

// ─── provisioning ──────────────────────────────────────────────────────────

/** First payment received: create the shop in the ERP and start the billing period. */
export async function activateClient(clientId: number) {
  const c = await prisma.client.findUniqueOrThrow({ where: { id: clientId }, include: { plan: true } });
  if (c.status === 'active' && c.erpTenantId) return c;
  await prisma.client.update({ where: { id: c.id }, data: { status: 'provisioning' } });
  try {
    const out = c.erpTenantId
      ? { tenantId: c.erpTenantId }
      : await erp.provision({
          shopName: c.shopName,
          slug: c.slug,
          ownerName: c.ownerName,
          ownerEmail: c.email,
          ownerPasswordHash: c.passwordHash ?? '',
          language: c.language,
          entitlements: entitlementFor({ ...c, status: 'active' }),
        });
    const today = todayIST();
    const updated = await prisma.client.update({
      where: { id: c.id },
      data: {
        erpTenantId: out.tenantId,
        status: 'active',
        activatedAt: new Date(),
        periodStart: today,
        nextChargeOn: periodEnd(today, c.cycle),
        passwordHash: null,
      },
      include: { plan: true },
    });
    await pushEntitlements(c.id);
    await sendEmail({ to: c.email, ...emails.welcome(c.shopName, env.erpAppUrl(c.slug)) });
    await audit(null, 'CLIENT_PROVISIONED', 'client', c.id, { slug: c.slug, tenantId: out.tenantId });
    return updated;
  } catch (e) {
    console.error(`[billing] provisioning ${c.slug} failed:`, (e as Error).message);
    await audit(null, 'PROVISION_FAILED', 'client', c.id, { error: (e as Error).message });
    // Stays "provisioning"; the billing job retries every hour.
    return prisma.client.findUniqueOrThrow({ where: { id: c.id }, include: { plan: true } });
  }
}

export async function ownerLoginUrl(c: Client) {
  const { code } = await erp.loginLink(c.slug, 'owner_first_login');
  return handoffUrl(c.slug, code);
}

// ─── changes ───────────────────────────────────────────────────────────────

/**
 * Plan or branch change. Branch/plan differences for the rest of the period are added to the
 * next charge (or credited); a new cycle starts at the next renewal. If the new charge no longer
 * fits the AutoPay ceiling, the owner is asked to approve a new mandate.
 */
export async function changeSubscription(clientId: number, input: { planCode?: string; cycle?: Cycle; branches?: number }, adminId: number | null) {
  const c = await prisma.client.findUniqueOrThrow({ where: { id: clientId }, include: { plan: true } });
  if (!c.plan) throw new AppError(409, 'NO_PLAN', 'This client has no plan');
  const newPlan = input.planCode && input.planCode !== c.plan.code ? await currentPlan(input.planCode) : c.plan;
  const branches = input.branches ?? c.branches;
  const cycle = (c.cycle as Cycle) ?? 'monthly';
  pricingError(() => periodPrice(planPrice(newPlan), branches, (input.cycle ?? cycle) as Cycle));

  let adjustment = 0;
  if (c.periodStart && c.nextChargeOn && (newPlan.id !== c.plan.id || branches !== c.branches)) {
    const today = todayIST();
    const daysLeft = daysBetween(today, c.nextChargeOn);
    const daysIn = daysBetween(c.periodStart, c.nextChargeOn);
    const before = periodPrice(planPrice(c.plan), c.branches, cycle).amount;
    const after = periodPrice(planPrice(newPlan), branches, cycle).amount;
    adjustment =
      newPlan.id === c.plan.id
        ? prorateBranchChange(planPrice(c.plan), cycle, c.branches, branches, daysLeft, daysIn)
        : Math.sign(after - before) * Math.round((Math.abs(after - before) * Math.max(0, daysLeft)) / Math.max(1, daysIn));
  }
  const updated = await prisma.client.update({
    where: { id: c.id },
    data: {
      planId: newPlan.id,
      branches,
      cycle: input.cycle ?? c.cycle,
      pendingAdjustment: c.pendingAdjustment + adjustment,
    },
    include: { plan: true },
  });
  await pushEntitlements(c.id);
  await audit(adminId, 'SUBSCRIPTION_CHANGED', 'client', c.id, { ...input, adjustment });

  const nextCharge = periodPrice(planPrice(newPlan), branches, updated.cycle as Cycle).amount + updated.pendingAdjustment;
  const needsNewMandate =
    updated.mandateStatus === 'active' && nextCharge <= env.perDebitLimit && !canChargeOnMandate(nextCharge, updated.mandateMax, env.perDebitLimit);
  return { client: updated, adjustment, nextCharge, needsNewMandate };
}

/** Owner approves a new AutoPay (after revoking it, or when charges grew past the old ceiling). */
export async function renewMandate(clientId: number) {
  const c = await prisma.client.findUniqueOrThrow({ where: { id: clientId }, include: { plan: true } });
  if (!c.plan) throw new AppError(409, 'NO_PLAN', 'No plan');
  const recurring = periodPrice(planPrice(c.plan), c.branches, c.cycle as Cycle).amount;
  if (recurring > env.perDebitLimit) throw new AppError(409, 'ABOVE_LIMIT', 'This plan is paid by payment link each period');
  const gatewayName = await defaultGateway();
  const gw = getGateway(gatewayName);
  const max = mandateMax(recurring, env.perDebitLimit);
  // Razorpay's registration link needs a small first amount; ₹1 is refunded by the gateway.
  const reg = await createReceipt(c, { kind: 'manual', description: 'UPI AutoPay approval', lines: [{ label: 'AutoPay approval (verification)', amount: 1 }], dueOn: todayIST(), status: 'charging' });
  const start = await gw.createMandate({
    payer: payer(c),
    receiptNumber: reg.number,
    firstAmount: 1,
    maxAmount: max,
    expiresOn: addMonths(todayIST(), 60),
    description: `Pawn ERP AutoPay for ${c.shopName}`,
    returnUrl: env.erpAppUrl(c.slug),
    gatewayCustomerId: c.gateway === gatewayName ? c.gatewayCustomerId : null,
  });
  await prisma.client.update({
    where: { id: c.id },
    data: { gateway: gatewayName, gatewayCustomerId: start.gatewayCustomerId ?? c.gatewayCustomerId, mandateId: start.mandateId ?? null, mandateStatus: 'pending', mandateMax: max },
  });
  return { url: start.redirectUrl };
}

export async function recordManualPayment(receiptId: number, adminId: number, note: string) {
  const r = await prisma.receipt.findUniqueOrThrow({ where: { id: receiptId } });
  if (r.status === 'paid') throw new AppError(409, 'ALREADY_PAID', 'Already paid');
  await prisma.receipt.update({ where: { id: r.id }, data: { recordedBy: adminId } });
  await markPaid(r.id, `manual: ${note}`.slice(0, 100), 'manual');
  await audit(adminId, 'MANUAL_PAYMENT', 'receipt', r.id, { note });
}

// ─── the billing job (hourly; every step is idempotent) ───────────────────

export async function runBillingCycle(now = new Date()) {
  const today = todayIST(now);
  const log: string[] = [];

  // 1. Renewal receipts + pre-debit notice, at least 24 hours before the debit.
  const due = await prisma.client.findMany({
    where: { status: { in: ['active', 'past_due'] }, nextChargeOn: { lte: addDays(today, 1) }, planId: { not: null } },
    include: { plan: true },
  });
  for (const c of due) {
    const periodStart = c.nextChargeOn!;
    const exists = await prisma.receipt.findFirst({ where: { clientId: c.id, kind: 'renewal', periodStart } });
    if (exists) continue;
    const period = periodPrice(planPrice(c.plan!), c.branches, c.cycle as Cycle);
    const lines = [...period.lines];
    if (c.pendingAdjustment) lines.push({ label: c.pendingAdjustment > 0 ? 'Branch/plan change last period' : 'Credit: branch/plan change', amount: c.pendingAdjustment });
    if (c.creditBalance) lines.push({ label: 'Credit', amount: -Math.min(c.creditBalance, period.amount) });
    const dueOn = periodStart > today ? periodStart : addDays(today, 1);
    const r = await createReceipt(c, {
      kind: 'renewal',
      description: `${c.cycle === 'yearly' ? 'Year' : 'Month'} from ${iso(periodStart)} · ${c.plan!.name} × ${c.branches}`,
      lines,
      dueOn,
      periodStart,
      periodEnd: periodEnd(periodStart, c.cycle),
      status: 'notice_sent',
    });
    await prisma.receipt.update({ where: { id: r.id }, data: { noticeSentAt: new Date() } });
    if (c.creditBalance) await prisma.client.update({ where: { id: c.id }, data: { creditBalance: Math.max(0, c.creditBalance - period.amount) } });
    const onMandate = c.mandateStatus === 'active' && canChargeOnMandate(r.amount, c.mandateMax, env.perDebitLimit);
    if (onMandate) {
      await sendEmail({ to: c.email, ...emails.preDebit(r.amount, iso(dueOn)!, r.description) });
      await sendOwnerWhatsApp(c.mobile, OWNER_TEMPLATES.preDebit, [`₹${r.amount.toLocaleString('en-IN')}`, iso(dueOn)!]);
    } else {
      const link = await ensurePayLink(r.id).catch(() => null);
      await prisma.receipt.update({ where: { id: r.id }, data: { method: 'link' } });
      await sendEmail({ to: c.email, subject: `Pawn ERP renewal: ₹${r.amount.toLocaleString('en-IN')} due ${iso(dueOn)}`, text: `Your renewal is due on ${iso(dueOn)}.${link ? `\nPay here: ${link.url}` : ''}` });
    }
    log.push(`notice ${c.slug} ${r.number} ₹${r.amount}`);
  }

  // 2. Debit receipts whose day has come (notice sent at least a day earlier).
  const toCharge = await prisma.receipt.findMany({
    where: {
      status: 'notice_sent',
      OR: [{ method: null }, { method: { not: 'link' } }],
      dueOn: { lte: today },
      noticeSentAt: { lte: new Date(now.getTime() - 24 * 3_600_000) },
    },
  });
  for (const r of toCharge) log.push(`charge ${r.number}: ${(await chargeReceipt(r.id)).status}`);

  // 3. Retries on day 1, 3 and 7.
  const retries = await prisma.receipt.findMany({ where: { status: 'failed', kind: { not: 'first' }, nextRetryOn: { lte: today } } });
  for (const r of retries) {
    await prisma.receipt.update({ where: { id: r.id }, data: { nextRetryOn: null } });
    log.push(`retry ${r.number}: ${(await chargeReceipt(r.id)).status}`);
  }

  // 4. Grace over: read-only (viewing and redemption still work in the ERP).
  const overdue = await prisma.client.findMany({ where: { status: 'past_due', graceUntil: { lt: today } } });
  for (const c of overdue) {
    await prisma.client.update({ where: { id: c.id }, data: { status: 'read_only' } });
    await pushEntitlements(c.id);
    const open = await prisma.receipt.findFirst({ where: { clientId: c.id, status: 'failed' }, orderBy: { id: 'desc' } });
    const link = open ? await ensurePayLink(open.id).catch(() => null) : null;
    await sendEmail({ to: c.email, ...emails.readOnly(c.shopName, link?.url ?? null) });
    await audit(null, 'CLIENT_READ_ONLY', 'client', c.id, {});
    log.push(`read-only ${c.slug}`);
  }

  // 5. Paid but not yet provisioned (ERP was down): try again.
  const stuck = await prisma.client.findMany({ where: { status: 'provisioning' } });
  for (const c of stuck) {
    const paid = await prisma.receipt.count({ where: { clientId: c.id, kind: 'first', status: 'paid' } });
    if (paid) log.push(`provision ${c.slug}: ${(await activateClient(c.id)).status}`);
  }

  // 6. Abandoned signups: reminders after 1 hour and 24 hours; removed after 30 days.
  const pending = await prisma.client.findMany({ where: { status: 'pending_payment' } });
  for (const c of pending) {
    const age = now.getTime() - c.createdAt.getTime();
    const url = `${env.publicSiteUrl}/signup.html?resume=${c.signupToken}`;
    if (age > 30 * 86_400_000) {
      await prisma.receipt.deleteMany({ where: { clientId: c.id, status: { not: 'paid' } } });
      const paid = await prisma.receipt.count({ where: { clientId: c.id } });
      if (!paid) {
        await prisma.migration.deleteMany({ where: { clientId: c.id } });
        await prisma.client.delete({ where: { id: c.id } });
        log.push(`purged ${c.slug}`);
      }
    } else if ((c.resumeCount === 0 && age > 3_600_000) || (c.resumeCount === 1 && age > 86_400_000)) {
      await sendEmail({ to: c.email, ...emails.resumeSignup(c.shopName, url) });
      await sendOwnerWhatsApp(c.mobile, OWNER_TEMPLATES.resume, [c.shopName, url]);
      await prisma.client.update({ where: { id: c.id }, data: { resumeCount: c.resumeCount + 1, resumeSentAt: now } });
      log.push(`resume ${c.slug}`);
    }
  }
  return log;
}

/** Daily usage from each shop (branches, staff, loans, messages). */
export async function snapshotUsage(now = new Date()) {
  const today = todayIST(now);
  const clients = await prisma.client.findMany({ where: { erpTenantId: { not: null }, status: { notIn: ['cancelled'] } } });
  for (const c of clients) {
    try {
      const u = await erp.usage(c.slug);
      await prisma.usageSnapshot.upsert({
        where: { clientId_takenOn: { clientId: c.id, takenOn: today } },
        update: { branches: u.branches, staff: u.staff, openLoans: u.openLoans, customers: u.customers, whatsapp: u.whatsappThisMonth, upi: u.upiThisMonth },
        create: { clientId: c.id, takenOn: today, branches: u.branches, staff: u.staff, openLoans: u.openLoans, customers: u.customers, whatsapp: u.whatsappThisMonth, upi: u.upiThisMonth },
      });
    } catch (e) {
      console.warn(`[usage] ${c.slug}: ${(e as Error).message}`);
    }
  }
}
