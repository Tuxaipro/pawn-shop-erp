import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { decryptField } from '../lib/crypto.js';
import { env } from '../lib/env.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

/**
 * Payment gateways for Cyberzio's own subscription billing. Neither gateway's plan objects are
 * used: both only hold a UPI AutoPay mandate (on-demand, "as presented"), and our billing job
 * decides when to charge and how much.
 *
 * BEFORE GOING LIVE: check each request against the gateway's current API reference
 * (Razorpay "Recurring Payments – UPI"; Cashfree "Subscriptions – on-demand") in test mode.
 */
export type GatewayName = 'razorpay' | 'cashfree' | 'mock';

export interface Payer {
  clientId: number;
  name: string;
  email: string;
  mobile: string;
}

export interface MandateRequest {
  payer: Payer;
  receiptNumber: string;
  /** Collected with the approval where the gateway supports it (Razorpay); else charged right after */
  firstAmount: number;
  maxAmount: number;
  expiresOn: Date;
  description: string;
  returnUrl: string;
  gatewayCustomerId?: string | null;
}

export interface MandateStart {
  redirectUrl: string;
  gatewayCustomerId?: string;
  /** Known now on Cashfree / mock; Razorpay sends the token id in the webhook */
  mandateId?: string;
  /** True when the first amount is collected together with the approval */
  collectsFirstPayment: boolean;
}

export interface ChargeRequest {
  payer: Payer;
  mandateId: string;
  gatewayCustomerId?: string | null;
  amount: number;
  receiptNumber: string;
  description: string;
}

export interface ChargeResult {
  /** The result arrives by webhook; success here only for synchronous gateways */
  status: 'pending' | 'success' | 'failed';
  gatewayRef?: string;
  reason?: string;
}

export type WebhookKind = 'mandate_active' | 'mandate_revoked' | 'payment_success' | 'payment_failed' | 'ignore';

export interface WebhookEvent {
  eventId: string;
  type: string;
  kind: WebhookKind;
  mandateId?: string;
  gatewayCustomerId?: string;
  receiptNumber?: string;
  gatewayRef?: string;
  amount?: number;
  maxAmount?: number;
  expiresOn?: Date;
  reason?: string;
}

export interface BillingGateway {
  name: GatewayName;
  createMandate(req: MandateRequest): Promise<MandateStart>;
  chargeMandate(req: ChargeRequest): Promise<ChargeResult>;
  cancelMandate(mandateId: string, gatewayCustomerId?: string | null): Promise<void>;
  createPaymentLink(req: { payer: Payer; amount: number; receiptNumber: string; description: string; returnUrl: string }): Promise<{ url: string; ref: string }>;
  verifyWebhook(rawBody: string, headers: Record<string, string | undefined>): boolean;
  parseWebhook(rawBody: string, headers: Record<string, string | undefined>): WebhookEvent;
}

interface Keys {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  live: boolean;
}

async function loadKeys(gateway: 'razorpay' | 'cashfree'): Promise<Keys> {
  const c = await prisma.gatewayConfig.findUnique({ where: { gateway } });
  if (!c?.keyId || !c.keySecretEnc) throw new AppError(503, 'GATEWAY_NOT_SET_UP', `${gateway} keys are not entered`);
  return {
    keyId: c.keyId,
    keySecret: decryptField(c.keySecretEnc),
    webhookSecret: c.webhookSecretEnc ? decryptField(c.webhookSecretEnc) : '',
    live: c.environment === 'live',
  };
}

async function http<T>(url: string, init: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    headers: { 'content-type': 'application/json', ...(init.headers as Record<string, string>) },
    signal: AbortSignal.timeout(20_000),
  }).catch((e: Error) => {
    throw new AppError(502, 'GATEWAY_DOWN', `Payment gateway not reachable: ${e.message}`);
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const b = body as { error?: { description?: string }; message?: string } | null;
    throw new AppError(502, 'GATEWAY_ERROR', b?.error?.description ?? b?.message ?? `Gateway error ${res.status}`, body);
  }
  return body as T;
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const paise = (rupees: number) => Math.round(rupees * 100);
const unix = (d: Date) => Math.floor(d.getTime() / 1000);

// ─── Razorpay ──────────────────────────────────────────────────────────────

export const razorpay: BillingGateway = {
  name: 'razorpay',

  async createMandate(req) {
    const k = await loadKeys('razorpay');
    const auth = { Authorization: 'Basic ' + Buffer.from(`${k.keyId}:${k.keySecret}`).toString('base64') };
    const customerId =
      req.gatewayCustomerId ??
      (
        await http<{ id: string }>('https://api.razorpay.com/v1/customers', {
          method: 'POST',
          headers: auth,
          json: { name: req.payer.name, email: req.payer.email, contact: req.payer.mobile, fail_existing: '0' },
        })
      ).id;
    // Registration link: the owner approves the UPI AutoPay mandate and pays the first amount.
    const link = await http<{ id: string; short_url: string }>('https://api.razorpay.com/v1/subscription_registration/auth_links', {
      method: 'POST',
      headers: auth,
      json: {
        customer: { name: req.payer.name, email: req.payer.email, contact: req.payer.mobile },
        type: 'link',
        amount: paise(req.firstAmount),
        currency: 'INR',
        description: req.description,
        receipt: req.receiptNumber,
        subscription_registration: {
          method: 'upi',
          max_amount: paise(req.maxAmount),
          expire_at: unix(req.expiresOn),
          frequency: 'as_presented',
        },
        notes: { receipt: req.receiptNumber, client_id: String(req.payer.clientId) },
        sms_notify: 0,
        email_notify: 0,
        expire_by: unix(new Date(Date.now() + 7 * 86_400_000)),
        callback_url: req.returnUrl,
        callback_method: 'get',
      },
    });
    return { redirectUrl: link.short_url, gatewayCustomerId: customerId, collectsFirstPayment: true };
  },

  async chargeMandate(req) {
    const k = await loadKeys('razorpay');
    const auth = { Authorization: 'Basic ' + Buffer.from(`${k.keyId}:${k.keySecret}`).toString('base64') };
    const order = await http<{ id: string }>('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: auth,
      json: { amount: paise(req.amount), currency: 'INR', receipt: req.receiptNumber, payment_capture: true, notes: { receipt: req.receiptNumber } },
    });
    const p = await http<{ razorpay_payment_id?: string }>('https://api.razorpay.com/v1/payments/create/recurring', {
      method: 'POST',
      headers: auth,
      json: {
        email: req.payer.email,
        contact: req.payer.mobile,
        amount: paise(req.amount),
        currency: 'INR',
        order_id: order.id,
        customer_id: req.gatewayCustomerId,
        token: req.mandateId,
        recurring: '1',
        description: req.description,
        notes: { receipt: req.receiptNumber },
      },
    });
    return { status: 'pending', gatewayRef: p.razorpay_payment_id ?? order.id };
  },

  async cancelMandate(mandateId, customerId) {
    if (!customerId) return;
    const k = await loadKeys('razorpay');
    await http(`https://api.razorpay.com/v1/customers/${customerId}/tokens/${mandateId}/cancel`, {
      method: 'PUT',
      headers: { Authorization: 'Basic ' + Buffer.from(`${k.keyId}:${k.keySecret}`).toString('base64') },
    });
  },

  async createPaymentLink(req) {
    const k = await loadKeys('razorpay');
    const r = await http<{ id: string; short_url: string }>('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(`${k.keyId}:${k.keySecret}`).toString('base64') },
      json: {
        amount: paise(req.amount),
        currency: 'INR',
        description: req.description,
        reference_id: req.receiptNumber,
        customer: { name: req.payer.name, contact: req.payer.mobile, email: req.payer.email },
        notify: { sms: false, email: false },
        callback_url: req.returnUrl,
        callback_method: 'get',
        notes: { receipt: req.receiptNumber },
      },
    });
    return { url: r.short_url, ref: r.id };
  },

  verifyWebhook(raw, headers) {
    // Checked against the stored secret by the webhook route (async); see verifyWithSecret.
    return !!headers['x-razorpay-signature'] && raw.length > 0;
  },

  parseWebhook(raw, headers) {
    const body = JSON.parse(raw) as {
      event: string;
      payload: Record<string, { entity: Record<string, unknown> }>;
    };
    const eventId = headers['x-razorpay-event-id'] ?? createHash('sha256').update(raw).digest('hex');
    const pay = body.payload.payment?.entity as
      | { id: string; amount: number; notes?: Record<string, string>; token_id?: string; customer_id?: string; error_description?: string; order_id?: string }
      | undefined;
    const token = body.payload.token?.entity as
      | { id: string; customer_id?: string; max_amount?: number; expired_at?: number; recurring_details?: { status?: string } }
      | undefined;
    const base = { eventId, type: body.event };
    switch (body.event) {
      case 'token.confirmed':
        return {
          ...base,
          kind: 'mandate_active',
          mandateId: token?.id,
          gatewayCustomerId: token?.customer_id,
          maxAmount: token?.max_amount ? token.max_amount / 100 : undefined,
          expiresOn: token?.expired_at ? new Date(token.expired_at * 1000) : undefined,
        };
      case 'token.cancelled':
      case 'token.rejected':
      case 'token.paused':
        return { ...base, kind: 'mandate_revoked', mandateId: token?.id, reason: body.event.replace('token.', '') };
      case 'payment.captured':
        return {
          ...base,
          kind: 'payment_success',
          receiptNumber: pay?.notes?.receipt,
          gatewayRef: pay?.id,
          amount: pay ? pay.amount / 100 : undefined,
          mandateId: pay?.token_id,
          gatewayCustomerId: pay?.customer_id,
        };
      case 'payment.failed':
        return { ...base, kind: 'payment_failed', receiptNumber: pay?.notes?.receipt, gatewayRef: pay?.id, reason: pay?.error_description ?? 'Payment failed' };
      case 'payment_link.paid': {
        const pl = body.payload.payment_link?.entity as { reference_id?: string; id?: string } | undefined;
        return { ...base, kind: 'payment_success', receiptNumber: pl?.reference_id, gatewayRef: pay?.id ?? pl?.id };
      }
      default:
        return { ...base, kind: 'ignore' };
    }
  },
};

// ─── Cashfree ──────────────────────────────────────────────────────────────

const CF_VERSION = '2025-01-01';
const cfBase = (live: boolean) => (live ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg');
const cfHeaders = (k: Keys) => ({ 'x-client-id': k.keyId, 'x-client-secret': k.keySecret, 'x-api-version': CF_VERSION });

export const cashfree: BillingGateway = {
  name: 'cashfree',

  async createMandate(req) {
    const k = await loadKeys('cashfree');
    const subscriptionId = `PE-${req.payer.clientId}-${randomBytes(4).toString('hex')}`;
    const r = await http<{ subscription_id: string; subscription_session_id: string; cf_subscription_id?: string }>(
      `${cfBase(k.live)}/subscriptions`,
      {
        method: 'POST',
        headers: cfHeaders(k),
        json: {
          subscription_id: subscriptionId,
          customer_details: { customer_name: req.payer.name, customer_email: req.payer.email, customer_phone: req.payer.mobile },
          plan_details: {
            plan_name: 'Pawn ERP subscription',
            plan_type: 'ON_DEMAND',
            plan_currency: 'INR',
            plan_max_amount: req.maxAmount,
            plan_note: req.description,
          },
          authorization_details: { authorization_amount: 1, authorization_amount_refund: true, payment_methods: ['upi'] },
          subscription_meta: { return_url: req.returnUrl },
          subscription_expiry_time: req.expiresOn.toISOString(),
          subscription_tags: { receipt: req.receiptNumber, client_id: String(req.payer.clientId) },
        },
      }
    );
    const page = new URL(`${env.publicSiteUrl}/pay-cashfree.html`);
    page.searchParams.set('session', r.subscription_session_id);
    page.searchParams.set('mode', k.live ? 'production' : 'sandbox');
    return { redirectUrl: page.toString(), mandateId: r.subscription_id, collectsFirstPayment: false };
  },

  async chargeMandate(req) {
    const k = await loadKeys('cashfree');
    const r = await http<{ payment_status?: string; cf_payment_id?: string }>(`${cfBase(k.live)}/subscriptions/pay`, {
      method: 'POST',
      headers: cfHeaders(k),
      json: {
        subscription_id: req.mandateId,
        payment_id: req.receiptNumber,
        payment_amount: req.amount,
        payment_type: 'CHARGE',
        payment_remarks: req.description.slice(0, 60),
      },
    });
    const st = (r.payment_status ?? '').toUpperCase();
    return { status: st === 'FAILED' ? 'failed' : 'pending', gatewayRef: r.cf_payment_id ?? req.receiptNumber };
  },

  async cancelMandate(mandateId) {
    const k = await loadKeys('cashfree');
    await http(`${cfBase(k.live)}/subscriptions/${mandateId}/manage`, {
      method: 'POST',
      headers: cfHeaders(k),
      json: { subscription_id: mandateId, action: 'CANCEL' },
    });
  },

  async createPaymentLink(req) {
    const k = await loadKeys('cashfree');
    const r = await http<{ link_url: string; cf_link_id?: string }>(`${cfBase(k.live)}/links`, {
      method: 'POST',
      headers: cfHeaders(k),
      json: {
        link_id: req.receiptNumber,
        link_amount: req.amount,
        link_currency: 'INR',
        link_purpose: req.description.slice(0, 500),
        customer_details: { customer_phone: req.payer.mobile, customer_email: req.payer.email, customer_name: req.payer.name },
        link_meta: { return_url: req.returnUrl },
        link_notify: { send_sms: false, send_email: false },
      },
    });
    return { url: r.link_url, ref: String(r.cf_link_id ?? req.receiptNumber) };
  },

  verifyWebhook(raw, headers) {
    return !!headers['x-webhook-signature'] && !!headers['x-webhook-timestamp'] && raw.length > 0;
  },

  parseWebhook(raw, headers) {
    const body = JSON.parse(raw) as { type: string; data: Record<string, unknown> };
    const eventId = headers['x-idempotency-key'] ?? createHash('sha256').update(raw).digest('hex');
    const d = body.data as {
      subscription_details?: { subscription_id?: string; subscription_status?: string; subscription_expiry_time?: string; plan_max_amount?: number };
      payment_id?: string;
      cf_payment_id?: string;
      subscription_id?: string;
      payment_amount?: number;
      failure_details?: { failure_reason?: string };
      link_id?: string;
      link_status?: string;
      order?: { order_tags?: Record<string, string> };
    };
    const base = { eventId, type: body.type };
    if (body.type.startsWith('SUBSCRIPTION_STATUS') || body.type === 'SUBSCRIPTION_AUTH_STATUS') {
      const st = (d.subscription_details?.subscription_status ?? '').toUpperCase();
      const id = d.subscription_details?.subscription_id;
      if (st === 'ACTIVE') {
        return {
          ...base,
          kind: 'mandate_active',
          mandateId: id,
          maxAmount: d.subscription_details?.plan_max_amount,
          expiresOn: d.subscription_details?.subscription_expiry_time ? new Date(d.subscription_details.subscription_expiry_time) : undefined,
        };
      }
      if (['CANCELLED', 'CUSTOMER_CANCELLED', 'CUSTOMER_PAUSED', 'EXPIRED', 'LINK_EXPIRED', 'BANK_APPROVAL_PENDING_FAILED'].includes(st)) {
        return { ...base, kind: 'mandate_revoked', mandateId: id, reason: st.toLowerCase() };
      }
      return { ...base, kind: 'ignore' };
    }
    if (body.type === 'SUBSCRIPTION_PAYMENT_SUCCESS') {
      return { ...base, kind: 'payment_success', receiptNumber: d.payment_id, gatewayRef: d.cf_payment_id ?? d.payment_id, amount: d.payment_amount, mandateId: d.subscription_id };
    }
    if (body.type === 'SUBSCRIPTION_PAYMENT_FAILED' || body.type === 'SUBSCRIPTION_PAYMENT_CANCELLED') {
      return { ...base, kind: 'payment_failed', receiptNumber: d.payment_id, gatewayRef: d.cf_payment_id, reason: d.failure_details?.failure_reason ?? 'Payment failed' };
    }
    if (body.type === 'PAYMENT_LINK_EVENT' && (d.link_status ?? '').toUpperCase() === 'PAID') {
      return { ...base, kind: 'payment_success', receiptNumber: d.link_id, gatewayRef: d.link_id };
    }
    return { ...base, kind: 'ignore' };
  },
};

/** Webhook signature checks against the secret stored in the admin panel. */
export async function verifyWebhookSignature(gateway: 'razorpay' | 'cashfree', raw: string, headers: Record<string, string | undefined>) {
  const k = await loadKeys(gateway);
  if (gateway === 'razorpay') {
    const sig = headers['x-razorpay-signature'] ?? '';
    if (!k.webhookSecret) return false;
    return safeEqual(createHmac('sha256', k.webhookSecret).update(raw).digest('hex'), sig);
  }
  const sig = headers['x-webhook-signature'] ?? '';
  const ts = headers['x-webhook-timestamp'] ?? '';
  // Cashfree signs "<timestamp><raw body>" with the client secret (or a separate webhook secret if set).
  const secret = k.webhookSecret || k.keySecret;
  return safeEqual(createHmac('sha256', secret).update(ts + raw).digest('base64'), sig);
}

// ─── Mock (development and automated tests only) ───────────────────────────

export const mockGateway: BillingGateway = {
  name: 'mock',
  async createMandate(req) {
    const mandateId = `mock_mandate_${req.payer.clientId}_${randomBytes(3).toString('hex')}`;
    const page = new URL(`${env.publicSiteUrl}/mock-pay.html`);
    page.searchParams.set('mandate', mandateId);
    page.searchParams.set('receipt', req.receiptNumber);
    page.searchParams.set('amount', String(req.firstAmount));
    page.searchParams.set('max', String(req.maxAmount));
    page.searchParams.set('return', req.returnUrl);
    return { redirectUrl: page.toString(), mandateId, gatewayCustomerId: `mock_cust_${req.payer.clientId}`, collectsFirstPayment: true };
  },
  async chargeMandate(req) {
    // A mandate id containing "fail" always fails (to try the retry flow).
    return req.mandateId.includes('fail')
      ? { status: 'failed', reason: 'Insufficient balance (mock)', gatewayRef: `mock_pay_${req.receiptNumber}` }
      : { status: 'success', gatewayRef: `mock_pay_${req.receiptNumber}` };
  },
  async cancelMandate() {},
  async createPaymentLink(req) {
    const page = new URL(`${env.publicSiteUrl}/mock-pay.html`);
    page.searchParams.set('receipt', req.receiptNumber);
    page.searchParams.set('amount', String(req.amount));
    page.searchParams.set('return', req.returnUrl);
    return { url: page.toString(), ref: `mock_link_${req.receiptNumber}` };
  },
  verifyWebhook: () => true,
  parseWebhook(raw) {
    return JSON.parse(raw) as WebhookEvent;
  },
};

export function getGateway(name: string | null | undefined): BillingGateway {
  if (name === 'razorpay') return razorpay;
  if (name === 'cashfree') return cashfree;
  if (name === 'mock' && env.gatewayMock) return mockGateway;
  throw new AppError(503, 'NO_GATEWAY', 'No payment gateway is switched on');
}

/** Gateway for new mandates: the default enabled one (mock in local development). */
export async function defaultGateway(): Promise<GatewayName> {
  const rows = await prisma.gatewayConfig.findMany({ where: { enabled: true } });
  const def = rows.find((r) => r.isDefault) ?? rows[0];
  if (def && (def.gateway === 'razorpay' || def.gateway === 'cashfree')) return def.gateway;
  if (env.gatewayMock) return 'mock';
  throw new AppError(503, 'NO_GATEWAY', 'No payment gateway is switched on. Turn one on in Billing & gateways.');
}
