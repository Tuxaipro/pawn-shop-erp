import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * WhatsApp sending through Meta's WhatsApp Cloud API (no SMS).
 * Kept behind an interface so a Business Solution Provider could be added later
 * without touching the triggers.
 */
export interface WhatsAppSender {
  phoneNumberId: string;
  accessToken: string;
}

export interface SendResult {
  ok: boolean;
  messageId?: string;
  /** Short reason for the log when ok is false. */
  error?: string;
  /** True when retrying cannot help (bad number, template missing, auth). */
  permanent?: boolean;
}

export interface WhatsAppProvider {
  sendTemplate(
    sender: WhatsAppSender,
    to: string,
    templateName: string,
    language: string,
    params: string[]
  ): Promise<SendResult>;
  sendText(sender: WhatsAppSender, to: string, text: string): Promise<SendResult>;
}

const GRAPH_VERSION = process.env.WA_GRAPH_VERSION ?? 'v21.0';

/** Indian mobile numbers to E.164 digits without '+', e.g. 9876543210 -> 919876543210. */
export function toWhatsAppNumber(raw: string): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `91${digits.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  return null;
}

/** Last 10 digits, for matching an incoming number to customers. */
export function nationalNumber(raw: string): string {
  return (raw ?? '').replace(/\D/g, '').slice(-10);
}

async function post(sender: WhatsAppSender, body: unknown): Promise<SendResult> {
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${sender.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${sender.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      messages?: { id: string }[];
      error?: { message?: string; code?: number };
    };
    if (res.ok && json.messages?.[0]?.id) return { ok: true, messageId: json.messages[0].id };
    const code = json.error?.code;
    // 131026 undeliverable / not on WhatsApp, 132001 template missing, 190 token, 100 bad param
    const permanent = res.status === 400 || res.status === 401 || res.status === 403 || code === 131026;
    return { ok: false, error: `${res.status} ${json.error?.message ?? 'send failed'}`.slice(0, 900), permanent };
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 900) };
  }
}

export const metaCloudProvider: WhatsAppProvider = {
  sendTemplate(sender, to, templateName, language, params) {
    return post(sender, {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: language },
        components: params.length
          ? [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }]
          : [],
      },
    });
  },
  sendText(sender, to, text) {
    return post(sender, { messaging_product: 'whatsapp', to, type: 'text', text: { body: text } });
  },
};

let provider: WhatsAppProvider = metaCloudProvider;

export function getWhatsAppProvider(): WhatsAppProvider {
  return provider;
}

/** Tests replace the provider with a fake. */
export function setWhatsAppProvider(p: WhatsAppProvider) {
  provider = p;
}

/** Checks Meta's X-Hub-Signature-256 header against the raw request body. */
export function verifyMetaSignature(rawBody: Buffer, header: string | undefined, appSecret: string): boolean {
  if (!header?.startsWith('sha256=') || !appSecret) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const given = Buffer.from(header.slice(7), 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Platform ("shared") sender from the environment. */
export function platformSender(): (WhatsAppSender & { appSecret: string }) | null {
  const phoneNumberId = process.env.WA_PLATFORM_PHONE_NUMBER_ID ?? '';
  const accessToken = process.env.WA_PLATFORM_ACCESS_TOKEN ?? '';
  if (!phoneNumberId || !accessToken) return null;
  return { phoneNumberId, accessToken, appSecret: process.env.WA_APP_SECRET ?? '' };
}
