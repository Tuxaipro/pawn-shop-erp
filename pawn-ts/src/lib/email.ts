/**
 * Email from a shop to its customers.
 *
 * shared mode: the platform mail server (SMTP_* settings below), sent as
 *              "<Shop name> <EMAIL_FROM address>" with replies going to the shop's address.
 * own mode:    the shop's own SMTP server and From address (saved in Settings, password encrypted).
 *
 * EMAIL_PROVIDER=console prints messages to the log instead of sending (development).
 */
import nodemailer, { type Transporter } from 'nodemailer';

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  attachments?: EmailAttachment[];
}

export interface ShopEmailConfig {
  mode: 'shared' | 'own';
  shopName: string;
  /** Reply-to (shared) or From (own) address */
  from: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassword: string;
}

export type SendResult = { ok: true; id?: string } | { ok: false; error: string; permanent?: boolean };

export interface EmailTransport {
  send(config: ShopEmailConfig, msg: EmailMessage): Promise<SendResult>;
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

export function isValidEmail(s: string | null | undefined): s is string {
  return !!s && s.length <= 200 && EMAIL_RE.test(s.trim());
}

/** Quote a display name for a From header. */
function displayName(name: string) {
  const clean = name.replace(/["\r\n<>]/g, '').trim() || 'Pawn shop';
  return `"${clean}"`;
}

function platformFromAddress() {
  const raw = process.env.EMAIL_FROM ?? 'no-reply@example.com';
  const m = /<([^>]+)>/.exec(raw);
  return (m ? m[1] : raw).trim();
}

/** True when the shop can send email with its current settings. */
export function emailReady(config: ShopEmailConfig): { ok: true } | { ok: false; reason: string } {
  if (config.mode === 'own') {
    if (!config.smtpHost) return { ok: false, reason: 'Mail server is not set up' };
    if (!isValidEmail(config.from)) return { ok: false, reason: 'From address is not set' };
    return { ok: true };
  }
  if ((process.env.EMAIL_PROVIDER ?? 'console') === 'smtp' && !process.env.SMTP_HOST) {
    return { ok: false, reason: 'Platform mail server is not set up' };
  }
  return { ok: true };
}

const consoleTransport: EmailTransport = {
  async send(config, msg) {
    console.log(
      `[email] from=${config.shopName} to=${msg.to} subject="${msg.subject}"${msg.attachments?.length ? ` (+${msg.attachments.length} attachment)` : ''}\n${msg.text}\n`
    );
    return { ok: true, id: 'console' };
  },
};

const transporters = new Map<string, Transporter>();
function transporterFor(host: string, port: number, user: string, pass: string) {
  const key = `${host}|${port}|${user}|${pass.length}`;
  let t = transporters.get(key);
  if (!t) {
    t = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: user ? { user, pass } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
    });
    transporters.set(key, t);
  }
  return t;
}

const smtpTransport: EmailTransport = {
  async send(config, msg) {
    const own = config.mode === 'own';
    const t = own
      ? transporterFor(config.smtpHost, config.smtpPort || 587, config.smtpUser, config.smtpPassword)
      : transporterFor(process.env.SMTP_HOST ?? '', Number(process.env.SMTP_PORT ?? 587), process.env.SMTP_USER ?? '', process.env.SMTP_PASS ?? '');
    const fromAddress = own ? config.from.trim() : platformFromAddress();
    const replyTo = msg.replyTo ?? (!own && isValidEmail(config.from) ? config.from.trim() : undefined);
    try {
      const r = await t.sendMail({
        from: `${displayName(config.shopName)} <${fromAddress}>`,
        replyTo,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        attachments: msg.attachments,
      });
      return { ok: true, id: r.messageId };
    } catch (e) {
      const err = e as Error & { responseCode?: number };
      // 5xx answers (bad address, rejected) will not succeed on retry.
      return { ok: false, error: err.message.slice(0, 900), permanent: !!err.responseCode && err.responseCode >= 500 };
    }
  },
};

let override: EmailTransport | null = null;
/** Tests replace the transport. */
export function setEmailTransport(t: EmailTransport | null) {
  override = t;
}

export function emailTransport(config: ShopEmailConfig): EmailTransport {
  if (override) return override;
  if (config.mode === 'own') return smtpTransport;
  return (process.env.EMAIL_PROVIDER ?? 'console') === 'smtp' ? smtpTransport : consoleTransport;
}

/** Plain text to simple HTML (links clickable). */
export function textToHtml(text: string, footer?: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const linked = (s: string) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
  const body = text
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${linked(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const foot = footer ? `<p style="margin:16px 0 0;color:#64748b;font-size:12px">${linked(footer)}</p>` : '';
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#0f172a;max-width:560px">${body}${foot}</div>`;
}
