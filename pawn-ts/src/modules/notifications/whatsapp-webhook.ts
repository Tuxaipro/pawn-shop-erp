import { Router, type Request } from 'express';
import { decryptField } from '../../lib/crypto.js';
import { basePrisma } from '../../lib/prisma.js';
import { getWhatsAppProvider, nationalNumber, platformSender, verifyMetaSignature } from './whatsapp-provider.js';

/**
 * Meta WhatsApp webhook (no login; every call is checked with X-Hub-Signature-256).
 * - delivery/read/failed status updates for messages we sent;
 * - customer replies: STOP opts them out; on the shared platform number other replies get an
 *   automatic answer with the shop's phone number.
 */
export const whatsappWebhookRouter = Router();

interface StatusEvent {
  phoneNumberId: string;
  messageId: string;
  status: string;
  timestamp?: number;
  error?: string;
}
interface InboundEvent {
  phoneNumberId: string;
  from: string;
  text: string;
}

export function parseWebhook(body: unknown): { statuses: StatusEvent[]; messages: InboundEvent[] } {
  const statuses: StatusEvent[] = [];
  const messages: InboundEvent[] = [];
  const entries = (body as { entry?: unknown[] })?.entry ?? [];
  for (const entry of entries as { changes?: { value?: Record<string, unknown> }[] }[]) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const phoneNumberId = String((value.metadata as { phone_number_id?: string })?.phone_number_id ?? '');
      for (const s of (value.statuses as Record<string, unknown>[]) ?? []) {
        const errors = s.errors as { title?: string; message?: string }[] | undefined;
        statuses.push({
          phoneNumberId,
          messageId: String(s.id ?? ''),
          status: String(s.status ?? ''),
          timestamp: s.timestamp ? Number(s.timestamp) : undefined,
          error: errors?.[0] ? String(errors[0].message ?? errors[0].title ?? '') : undefined,
        });
      }
      for (const m of (value.messages as Record<string, unknown>[]) ?? []) {
        const text =
          (m.text as { body?: string })?.body ??
          (m.button as { text?: string })?.text ??
          (m.interactive as { button_reply?: { title?: string } })?.button_reply?.title ??
          '';
        messages.push({ phoneNumberId, from: String(m.from ?? ''), text: String(text) });
      }
    }
  }
  return { statuses, messages };
}

export const STOP_WORDS = new Set(['STOP', 'UNSUBSCRIBE', 'STOP ALL', 'நிறுத்து']);

const RANK: Record<string, number> = { pending: 0, skipped: 0, failed: 1, sent: 2, delivered: 3, read: 4 };

/** App secrets that may have signed a call for this phone number id. */
async function candidateSecrets(phoneNumberId: string): Promise<string[]> {
  const secrets = new Set<string>();
  if (process.env.WA_APP_SECRET) secrets.add(process.env.WA_APP_SECRET);
  if (phoneNumberId) {
    const own = await basePrisma.organizationSettings.findMany({
      where: { waPhoneNumberId: phoneNumberId, waAppSecretEnc: { not: null } },
      select: { waAppSecretEnc: true },
    });
    for (const o of own) {
      try {
        secrets.add(decryptField(o.waAppSecretEnc!));
      } catch {
        /* unreadable secret: ignore */
      }
    }
  }
  return [...secrets];
}

async function applyStatus(s: StatusEvent) {
  if (!s.messageId) return;
  const n = await basePrisma.notification.findFirst({ where: { providerMessageId: s.messageId } });
  if (!n) return;
  const next = s.status === 'failed' ? 'failed' : s.status;
  if (!(next in RANK) || (RANK[next] <= RANK[n.status] && next !== 'failed')) return;
  const at = s.timestamp ? new Date(s.timestamp * 1000) : new Date();
  await basePrisma.notification.update({
    where: { id: n.id },
    data: {
      status: next,
      ...(next === 'delivered' ? { deliveredOn: at } : {}),
      ...(next === 'read' ? { readOn: at, deliveredOn: n.deliveredOn ?? at } : {}),
      ...(next === 'failed' ? { error: s.error ?? 'Delivery failed' } : {}),
    },
  });
}

/** Tenants a reply on this number belongs to: the shop's own number, or every shop on the shared one. */
async function tenantsForNumber(phoneNumberId: string): Promise<number[] | 'shared'> {
  const platform = platformSender();
  if (platform && platform.phoneNumberId === phoneNumberId) return 'shared';
  const own = await basePrisma.organizationSettings.findMany({
    where: { waPhoneNumberId: phoneNumberId },
    select: { tenantId: true },
  });
  return own.map((o) => o.tenantId);
}

async function handleInbound(m: InboundEvent) {
  const national = nationalNumber(m.from);
  if (national.length !== 10) return;
  const scope = await tenantsForNumber(m.phoneNumberId);
  const tenantFilter =
    scope === 'shared'
      ? { tenantId: { in: (await basePrisma.organizationSettings.findMany({ where: { whatsappMode: 'shared' }, select: { tenantId: true } })).map((o) => o.tenantId) } }
      : { tenantId: { in: scope } };

  if (STOP_WORDS.has(m.text.trim().toUpperCase()) || STOP_WORDS.has(m.text.trim())) {
    await basePrisma.customer.updateMany({
      where: {
        ...tenantFilter,
        OR: [{ whatsappNo: { endsWith: national } }, { mobileNo: { endsWith: national } }],
      },
      data: { whatsappOptIn: false, whatsappOptInAt: null, whatsappOptInSource: 'stop_reply' },
    });
    return;
  }

  // Shared number: nobody reads replies, so point the customer to the shop that wrote last.
  if (scope === 'shared') {
    const platform = platformSender();
    const last = await basePrisma.notification.findFirst({
      where: { recipient: `91${national}`, ...tenantFilter },
      orderBy: { createdOn: 'desc' },
      include: { branch: { select: { name: true, phone: true } } },
    });
    if (!platform || !last) return;
    const shop = await basePrisma.organizationSettings.findUnique({
      where: { tenantId: last.tenantId },
      select: { companyName: true },
    });
    const phone = last.branch?.phone ? ` Please call ${last.branch.phone}.` : ' Please contact the shop.';
    await getWhatsAppProvider().sendText(
      platform,
      `91${national}`,
      `This number only sends updates from ${shop?.companyName || 'your pawn shop'}; replies are not read.${phone} Reply STOP to stop messages.`
    );
  }
}

/** Meta's one-time subscription check. */
whatsappWebhookRouter.get('/whatsapp', (req, res) => {
  const ok =
    req.query['hub.mode'] === 'subscribe' &&
    !!process.env.WA_WEBHOOK_VERIFY_TOKEN &&
    req.query['hub.verify_token'] === process.env.WA_WEBHOOK_VERIFY_TOKEN;
  if (!ok) {
    res.sendStatus(403);
    return;
  }
  res.status(200).send(String(req.query['hub.challenge'] ?? ''));
});

whatsappWebhookRouter.post('/whatsapp', async (req: Request & { rawBody?: Buffer }, res) => {
  const raw = req.rawBody;
  const parsed = parseWebhook(req.body);
  const phoneNumberId = parsed.statuses[0]?.phoneNumberId ?? parsed.messages[0]?.phoneNumberId ?? '';
  const secrets = raw ? await candidateSecrets(phoneNumberId) : [];
  const signature = req.header('x-hub-signature-256');
  if (!raw || !secrets.some((secret) => verifyMetaSignature(raw, signature, secret))) {
    res.sendStatus(401);
    return;
  }
  res.sendStatus(200); // answer quickly; Meta retries slow webhooks
  try {
    for (const s of parsed.statuses) await applyStatus(s);
    for (const m of parsed.messages) await handleInbound(m);
  } catch (e) {
    console.error('[whatsapp webhook]', e);
  }
});
