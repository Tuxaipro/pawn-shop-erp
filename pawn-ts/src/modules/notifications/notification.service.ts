import type { Prisma } from '@prisma/client';
import { formatDateOnly } from '../../lib/loan-dates.js';
import { dec } from '../../lib/loan-helper.js';
import { prisma } from '../../lib/prisma.js';
import { getDeploymentMode } from '../../lib/deployment.js';
import { AppError } from '../../shared/errors.js';
import { emailReady, emailTransport, isValidEmail, textToHtml } from '../../lib/email.js';
import { pawnTicketPdf } from '../../lib/pawn-ticket-pdf.js';
import { getEmailConfig, getWhatsappConfig } from '../settings/organization.service.js';
import {
  getWhatsAppProvider,
  platformSender,
  toWhatsAppNumber,
  type WhatsAppSender,
} from './whatsapp-provider.js';
import { DEFAULT_TEMPLATES, emailSubjectFor, pickTemplateBody, renderTemplate, waLanguageFor } from './templates.js';

export type TemplateVars = Record<string, string | number>;

/** Retry back-off after a failed send: 1, 5 and 30 minutes, then the message is marked failed. */
export const RETRY_DELAYS_MIN = [1, 5, 30];

// ─── Quiet hours (India time) ────────────────────────────────────────────────

/** No messages between 20:00 and 09:00 IST (OTPs excepted). Returns when sending may resume. */
export function quietHoursResume(now: Date = new Date()): Date | null {
  const IST_OFFSET_MIN = 330;
  const ist = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const h = ist.getUTCHours();
  if (h >= 9 && h < 20) return null;
  const resume = new Date(ist);
  if (h >= 20) resume.setUTCDate(resume.getUTCDate() + 1);
  resume.setUTCHours(9, 0, 0, 0);
  return new Date(resume.getTime() - IST_OFFSET_MIN * 60_000);
}

// ─── Templates ───────────────────────────────────────────────────────────────

/** Adds any missing default templates for the current shop; never overwrites edits. */
export async function ensureDefaultTemplates() {
  const existing = await prisma.notificationTemplate.findMany({ select: { key: true, waTemplateName: true, id: true, bodies: true } });
  const byKey = new Map(existing.map((t) => [t.key, t]));
  for (const t of DEFAULT_TEMPLATES) {
    const row = byKey.get(t.key);
    if (!row) {
      await prisma.notificationTemplate.create({
        data: {
          key: t.key,
          channel: 'whatsapp',
          bodyEn: t.bodyEn,
          bodyTa: t.bodyTa,
          waTemplateName: t.waTemplateName,
          waCategory: t.waCategory,
          paramOrder: t.paramOrder,
          bodies: t.bodies,
          waStatus: 'draft',
        },
      });
    } else if (row.bodies == null && t.bodies) {
      // Phase 4: fill Malayalam, Kannada, Telugu and Hindi text once; later edits are kept.
      await prisma.notificationTemplate.update({ where: { id: row.id }, data: { bodies: t.bodies } });
    }
    if (row && !row.waTemplateName) {
      // Templates from before WhatsApp: switch the channel and fill the WhatsApp fields.
      await prisma.notificationTemplate.update({
        where: { id: row.id },
        data: {
          channel: 'whatsapp',
          bodyEn: t.bodyEn,
          bodyTa: t.bodyTa,
          waTemplateName: t.waTemplateName,
          waCategory: t.waCategory,
          paramOrder: t.paramOrder,
        },
      });
    }
  }
}

// ─── Queueing ────────────────────────────────────────────────────────────────

interface QueueInput {
  templateKey: string;
  vars: TemplateVars;
  customer: {
    id: bigint;
    name: string;
    mobileNo: string;
    whatsappNo: string;
    whatsappOptIn: boolean;
    preferredLanguage: string;
    email?: string | null;
  };
  branchId?: number;
  loanId?: bigint;
  /** Template for the email copy when it differs (e.g. the reminder with the portal link). */
  emailTemplateKey?: string;
  /** Attach the pawn ticket PDF to the email copy. */
  attachTicket?: boolean;
}

/**
 * Records a message in the log. It goes out only if notifications are on, the customer opted
 * in, has a WhatsApp number and the template is approved; otherwise it is logged as skipped
 * with the reason, so staff know to hand over the printed receipt.
 */
export async function queueMessage(input: QueueInput) {
  const config = await getWhatsappConfig();
  if (!config.notificationsEnabled) return null;

  const template = await prisma.notificationTemplate.findFirst({ where: { key: input.templateKey } });
  if (!template) return null;

  const vars = { shop_name: config.shopName || 'Pawn shop', ...input.vars };
  const body = renderTemplate(pickTemplateBody(template, input.customer.preferredLanguage), vars);
  const to = toWhatsAppNumber(input.customer.whatsappNo || input.customer.mobileNo);

  let status = 'pending';
  let error: string | null = null;
  if (!input.customer.whatsappOptIn) [status, error] = ['skipped', 'Customer has not opted in to WhatsApp'];
  else if (!to) [status, error] = ['skipped', 'Not on WhatsApp (no valid mobile number)'];
  else if (template.waStatus !== 'approved' || !template.waTemplateName) {
    [status, error] = ['skipped', 'WhatsApp template not approved yet'];
  }

  await queueEmailCopy(input, vars);

  const paramOrder = Array.isArray(template.paramOrder) ? (template.paramOrder as string[]) : [];
  return prisma.notification.create({
    data: {
      branchId: input.branchId,
      customerId: input.customer.id,
      loanId: input.loanId,
      channel: 'whatsapp',
      language: input.customer.preferredLanguage || 'en',
      recipient: to ?? (input.customer.whatsappNo || input.customer.mobileNo || ''),
      body,
      templateKey: input.templateKey,
      params: paramOrder.map((k) => String(vars[k as keyof typeof vars] ?? '')) as Prisma.InputJsonValue,
      status,
      error,
    },
  });
}

/**
 * Email copy of a customer message, when the shop has email on and the customer has an
 * address. Email does not wait for Meta template approval. Never throws.
 */
async function queueEmailCopy(input: QueueInput, vars: TemplateVars) {
  try {
    if (!isValidEmail(input.customer.email)) return null;
    const config = await getEmailConfig();
    if (!config.enabled) return null;
    const key = input.emailTemplateKey ?? input.templateKey;
    const lang = input.customer.preferredLanguage || 'en';
    const subject = emailSubjectFor(key, lang, vars);
    if (!subject) return null;
    const template = await prisma.notificationTemplate.findFirst({ where: { key } });
    if (!template) return null;
    const ready = emailReady(config);
    return await prisma.notification.create({
      data: {
        branchId: input.branchId,
        customerId: input.customer.id,
        loanId: input.loanId,
        channel: 'email',
        language: lang,
        recipient: input.customer.email!.trim(),
        subject: subject.slice(0, 500),
        body: renderTemplate(pickTemplateBody(template, lang), vars),
        templateKey: key,
        params: (input.attachTicket ? { attach: 'pawn_ticket' } : {}) as Prisma.InputJsonValue,
        status: ready.ok ? 'pending' : 'skipped',
        error: ready.ok ? null : ready.reason,
      },
    });
  } catch (e) {
    console.error('[notifications] email copy not queued:', e);
    return null;
  }
}

/**
 * A message to the shop's own staff (e.g. the owner approving a packet release). The owner
 * has agreed to these by entering the branch WhatsApp number, so there is no opt-in check.
 */
export async function queueStaffMessage(input: { templateKey: string; to: string; vars: TemplateVars; branchId?: number; language?: string }) {
  try {
    const config = await getWhatsappConfig();
    if (!config.notificationsEnabled) return null;
    const template = await prisma.notificationTemplate.findFirst({ where: { key: input.templateKey } });
    if (!template) return null;
    const vars = { shop_name: config.shopName || 'Pawn shop', ...input.vars };
    const to = toWhatsAppNumber(input.to);
    let status = 'pending';
    let error: string | null = null;
    if (!to) [status, error] = ['skipped', 'Branch has no WhatsApp number'];
    else if (template.waStatus !== 'approved' || !template.waTemplateName) [status, error] = ['skipped', 'WhatsApp template not approved yet'];
    const paramOrder = Array.isArray(template.paramOrder) ? (template.paramOrder as string[]) : [];
    return await prisma.notification.create({
      data: {
        branchId: input.branchId,
        channel: 'whatsapp',
        language: input.language ?? 'en',
        recipient: to ?? input.to,
        body: renderTemplate(pickTemplateBody(template, input.language ?? 'en'), vars),
        templateKey: input.templateKey,
        params: paramOrder.map((k) => String(vars[k as keyof typeof vars] ?? '')) as Prisma.InputJsonValue,
        status,
        error,
      },
    });
  } catch (e) {
    console.error('[notifications] staff message not queued:', e);
    return null;
  }
}

// ─── Sending ─────────────────────────────────────────────────────────────────

export async function resolveSender(): Promise<WhatsAppSender | null> {
  const config = await getWhatsappConfig();
  if (config.mode === 'own' || getDeploymentMode() === 'onprem') {
    return config.phoneNumberId && config.accessToken
      ? { phoneNumberId: config.phoneNumberId, accessToken: config.accessToken }
      : null;
  }
  return platformSender();
}

/** Sends due messages for the current shop. Called every minute by the worker. */
export async function processPendingNotifications(limit = 50, now: Date = new Date()) {
  const due = await prisma.notification.findMany({
    where: {
      status: 'pending',
      channel: 'whatsapp',
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    },
    orderBy: { createdOn: 'asc' },
    take: limit,
  });
  if (due.length === 0) return { processed: 0, sent: 0, failed: 0, deferred: 0 };

  const resume = quietHoursResume(now);
  if (resume) {
    await prisma.notification.updateMany({
      where: { id: { in: due.map((n) => n.id) } },
      data: { nextAttemptAt: resume },
    });
    return { processed: due.length, sent: 0, failed: 0, deferred: due.length };
  }

  const sender = await resolveSender();
  const templates = await prisma.notificationTemplate.findMany();
  const byKey = new Map(templates.map((t) => [t.key, t]));
  const provider = getWhatsAppProvider();
  let sent = 0;
  let failed = 0;

  for (const n of due) {
    const template = n.templateKey ? byKey.get(n.templateKey) : undefined;
    if (!sender || !template?.waTemplateName) {
      await prisma.notification.update({
        where: { id: n.id },
        data: {
          status: 'failed',
          error: !sender ? 'WhatsApp sender is not set up' : 'Template missing',
        },
      });
      failed++;
      continue;
    }
    const params = Array.isArray(n.params) ? (n.params as string[]) : [];
    const result = await provider.sendTemplate(sender, n.recipient, template.waTemplateName, waLanguageFor(n.language), params);
    if (result.ok) {
      await prisma.notification.update({
        where: { id: n.id },
        data: { status: 'sent', sentOn: new Date(), providerMessageId: result.messageId, error: null, attempts: n.attempts + 1 },
      });
      sent++;
      continue;
    }
    const attempts = n.attempts + 1;
    const delay = RETRY_DELAYS_MIN[attempts - 1];
    const giveUp = result.permanent || delay === undefined;
    await prisma.notification.update({
      where: { id: n.id },
      data: {
        attempts,
        error: result.error,
        status: giveUp ? 'failed' : 'pending',
        nextAttemptAt: giveUp ? null : new Date(now.getTime() + delay * 60_000),
      },
    });
    if (giveUp) failed++;
  }
  return { processed: due.length, sent, failed, deferred: 0 };
}

/** Sends due emails for the current shop. Called every minute by the worker (no quiet hours). */
export async function processPendingEmails(limit = 30, now: Date = new Date()) {
  const due = await prisma.notification.findMany({
    where: { status: 'pending', channel: 'email', OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
    orderBy: { createdOn: 'asc' },
    take: limit,
  });
  if (due.length === 0) return { processed: 0, sent: 0, failed: 0 };
  const config = await getEmailConfig();
  const ready = emailReady(config);
  let sent = 0;
  let failed = 0;
  for (const n of due) {
    if (!config.enabled || !ready.ok) {
      await prisma.notification.update({
        where: { id: n.id },
        data: { status: 'skipped', error: !config.enabled ? 'Email is turned off' : ready.ok ? null : ready.reason },
      });
      continue;
    }
    const params = (n.params ?? {}) as { attach?: string };
    let attachments: { filename: string; content: Buffer; contentType: string }[] | undefined;
    if (params.attach === 'pawn_ticket' && n.loanId) {
      try {
        const loan = await prisma.loan.findUnique({ where: { id: n.loanId }, select: { invoiceNo: true } });
        attachments = [{ filename: `pawn-ticket-${loan?.invoiceNo ?? n.loanId}.pdf`, content: await pawnTicketPdf(n.loanId), contentType: 'application/pdf' }];
      } catch (e) {
        console.error('[notifications] pawn ticket PDF failed:', e);
      }
    }
    const footer = `${config.shopName || 'Pawn shop'}${config.mode === 'shared' && isValidEmail(config.from) ? ' - reply to this email to contact the shop.' : ''}`;
    const result = await emailTransport({ ...config }).send(config, {
      to: n.recipient,
      subject: n.subject ?? config.shopName,
      text: `${n.body}

-- 
${footer}`,
      html: textToHtml(n.body, footer),
      attachments,
    });
    if (result.ok) {
      await prisma.notification.update({
        where: { id: n.id },
        data: { status: 'sent', sentOn: new Date(), providerMessageId: result.id ?? null, error: null, attempts: n.attempts + 1 },
      });
      sent++;
      continue;
    }
    const attempts = n.attempts + 1;
    const delay = RETRY_DELAYS_MIN[attempts - 1];
    const giveUp = !!result.permanent || delay === undefined;
    await prisma.notification.update({
      where: { id: n.id },
      data: {
        attempts,
        error: result.error,
        status: giveUp ? 'failed' : 'pending',
        nextAttemptAt: giveUp ? null : new Date(now.getTime() + delay * 60_000),
      },
    });
    if (giveUp) failed++;
  }
  return { processed: due.length, sent, failed };
}

/** Sends a test email with the shop's current settings. */
export async function testEmail(to: string) {
  if (!isValidEmail(to)) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a valid email address');
  const config = await getEmailConfig();
  const ready = emailReady(config);
  if (!ready.ok) throw new AppError(422, 'EMAIL_NOT_READY', ready.reason);
  const body = 'This is a test email from your pawn shop software. Customer emails will look like this.';
  const r = await emailTransport(config).send(config, {
    to: to.trim(),
    subject: `${config.shopName || 'Pawn shop'}: test email`,
    text: body,
    html: textToHtml(body, config.shopName),
  });
  if (!r.ok) throw new AppError(502, 'EMAIL_FAILED', `Could not send: ${r.error}`);
  return { ok: true };
}

export async function retryNotification(id: number) {
  const n = await prisma.notification.findUnique({ where: { id: BigInt(id) } });
  if (!n) throw new AppError(404, 'NOT_FOUND', 'Message not found');
  if (n.status === 'sent' || n.status === 'delivered' || n.status === 'read') {
    throw new AppError(409, 'ALREADY_SENT', 'Message was already sent');
  }
  await prisma.notification.update({
    where: { id: n.id },
    data: { status: 'pending', attempts: 0, nextAttemptAt: null, error: null },
  });
  return { id, status: 'pending' };
}

/** Sends one template to a staff member's number to check it works. */
export async function testSendTemplate(key: string, to: string) {
  const number = toWhatsAppNumber(to);
  if (!number) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a valid Indian mobile number');
  const template = await prisma.notificationTemplate.findFirst({ where: { key } });
  if (!template?.waTemplateName) throw new AppError(404, 'NOT_FOUND', 'Template not found');
  const sender = await resolveSender();
  if (!sender) throw new AppError(422, 'WHATSAPP_NOT_CONFIGURED', 'WhatsApp sender is not set up');
  const paramOrder = Array.isArray(template.paramOrder) ? (template.paramOrder as string[]) : [];
  const result = await getWhatsAppProvider().sendTemplate(
    sender,
    number,
    template.waTemplateName,
    'en',
    paramOrder.map((p) => (p === 'shop_name' ? 'Test' : `[${p}]`))
  );
  if (!result.ok) throw new AppError(502, 'WHATSAPP_SEND_FAILED', result.error ?? 'Send failed');
  return { messageId: result.messageId };
}

export async function listNotifications(params: {
  status?: string;
  branchId?: number;
  page: number;
  limit: number;
}) {
  const where: Prisma.NotificationWhereInput = {
    ...(params.status ? { status: params.status } : {}),
    ...(params.branchId ? { branchId: params.branchId } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdOn: 'desc' },
      skip: (params.page - 1) * params.limit,
      take: params.limit,
    }),
    prisma.notification.count({ where }),
  ]);
  return {
    items: rows.map((n) => ({
      id: Number(n.id),
      channel: n.channel,
      language: n.language,
      recipient: n.recipient,
      body: n.body,
      status: n.status,
      error: n.error,
      attempts: n.attempts,
      templateKey: n.templateKey,
      loanId: n.loanId ? Number(n.loanId) : null,
      createdOn: n.createdOn.toISOString(),
      sentOn: n.sentOn?.toISOString() ?? null,
      deliveredOn: n.deliveredOn?.toISOString() ?? null,
      readOn: n.readOn?.toISOString() ?? null,
      nextAttemptAt: n.nextAttemptAt?.toISOString() ?? null,
    })),
    pagination: { page: params.page, limit: params.limit, total, totalPages: Math.ceil(total / params.limit) },
  };
}

/** Messages sent per branch this month (for message packs / resale). */
export async function monthlyCounts(month?: string) {
  const start = month ? new Date(`${month}-01T00:00:00Z`) : new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const rows = await prisma.notification.groupBy({
    by: ['branchId', 'status'],
    where: { createdOn: { gte: start, lt: end } },
    _count: { _all: true },
  });
  return { month: formatDateOnly(start).slice(0, 7), rows: rows.map((r) => ({ branchId: r.branchId, status: r.status, count: r._count._all })) };
}

export { dec };
