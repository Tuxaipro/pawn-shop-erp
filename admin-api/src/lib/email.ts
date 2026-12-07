import nodemailer, { type Transporter } from 'nodemailer';
import { env } from './env.js';

/**
 * Email behind one interface, so the provider can change (Amazon SES, Zoho ZeptoMail and
 * Postmark all offer SMTP). EMAIL_PROVIDER=console prints mails to the log (development).
 */
export interface Attachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: Attachment[];
}

export interface EmailProvider {
  send(msg: EmailMessage): Promise<{ ok: boolean; id?: string; error?: string }>;
}

const consoleProvider: EmailProvider = {
  async send(msg) {
    console.log(`[email] to=${msg.to} subject="${msg.subject}"${msg.attachments?.length ? ` (+${msg.attachments.length} attachment)` : ''}\n${msg.text}\n`);
    return { ok: true, id: 'console' };
  },
};

let transporter: Transporter | null = null;
const smtpProvider: EmailProvider = {
  async send(msg) {
    transporter ??= nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: Number(process.env.SMTP_PORT ?? 587) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
    try {
      const r = await transporter.sendMail({
        from: process.env.EMAIL_FROM ?? 'Pawn ERP <no-reply@example.com>',
        replyTo: process.env.EMAIL_REPLY_TO || undefined,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        attachments: msg.attachments,
      });
      return { ok: true, id: r.messageId };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
};

let override: EmailProvider | null = null;
export function setEmailProvider(p: EmailProvider | null) {
  override = p;
}

export function emailProvider(): EmailProvider {
  if (override) return override;
  return (process.env.EMAIL_PROVIDER ?? 'console') === 'smtp' ? smtpProvider : consoleProvider;
}

/** Never throws: a mail problem must not undo a payment or signup. */
export async function sendEmail(msg: EmailMessage) {
  if (!msg.to) return { ok: false, error: 'no address' };
  const r = await emailProvider().send(msg).catch((e: Error) => ({ ok: false, error: e.message }));
  if (!r.ok) console.error(`[email] to ${msg.to} failed: ${r.error}`);
  return r;
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const sign = () => `\n\n— ${env.company.name}\n${env.company.supportPhone ? `Call/WhatsApp ${env.company.supportPhone} · ` : ''}${env.company.supportEmail}`;

/** Owner emails. English for now; Tamil and the other languages follow with Phase 4 translations. */
export const emails = {
  welcome: (shop: string, url: string) => ({
    subject: `Your shop ${shop} is ready`,
    text: `Welcome! ${shop} is set up.\n\nSign in at: ${url}\n\nNext: add today's gold rate, your interest slabs and each branch's UPI ID. Our team can import your old records.${sign()}`,
  }),
  receipt: (number: string, amount: number, what: string) => ({
    subject: `Payment receipt ${number} — ${inr(amount)}`,
    text: `We received ${inr(amount)} for ${what}. The receipt is attached.${sign()}`,
  }),
  preDebit: (amount: number, date: string, what: string) => ({
    subject: `AutoPay: ${inr(amount)} will be debited on ${date}`,
    text: `This is your advance notice: ${inr(amount)} for ${what} will be debited from your UPI AutoPay on ${date}. You will also get a notice in your UPI app. To change your plan, open Subscription & billing.${sign()}`,
  }),
  failed: (amount: number, reason: string, retryOn: string | null, payUrl: string | null) => ({
    subject: `Payment of ${inr(amount)} failed`,
    text: `We could not collect ${inr(amount)} (${reason}).${retryOn ? ` We will try again on ${retryOn}.` : ''}${payUrl ? `\nPay now: ${payUrl}` : ''}\nIf it stays unpaid, your account becomes read-only: you can view records and take payments, but not create new loans.${sign()}`,
  }),
  readOnly: (shop: string, payUrl: string | null) => ({
    subject: `${shop} is now read-only`,
    text: `Your subscription payment is overdue, so new loans are paused. Viewing records and taking customer payments still work.${payUrl ? `\nPay now to restore full access: ${payUrl}` : ''}${sign()}`,
  }),
  mandateRevoked: (url: string) => ({
    subject: 'Your UPI AutoPay was cancelled',
    text: `Your UPI AutoPay for Pawn ERP was cancelled from your UPI app, so we cannot collect the next payment automatically. Approve a new AutoPay here: ${url}${sign()}`,
  }),
  resumeSignup: (shop: string, url: string) => ({
    subject: `Finish setting up ${shop}`,
    text: `You started signing up ${shop} but the payment was not completed. Continue here: ${url}${sign()}`,
  }),
  teamDemo: (name: string, shop: string, mobile: string, state: string) => ({
    subject: `New demo request: ${shop}`,
    text: `${name} (${shop}, ${state}) asked for a demo. Mobile: ${mobile}. Open CRM & demos in the admin panel.`,
  }),
  teamFailedDebit: (shop: string, amount: number, reason: string) => ({
    subject: `Failed debit: ${shop} ${inr(amount)}`,
    text: `${shop}: ${inr(amount)} failed (${reason}). See Billing & gateways.`,
  }),
};
