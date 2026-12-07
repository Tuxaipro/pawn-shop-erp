import { createHmac, generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.GATEWAY_MOCK = '1';
process.env.CONTROL_PLANE_SECRET = 's'.repeat(40);
process.env.ERP_API_URL = 'http://erp.test/api/v1';

const { prisma } = await import('../src/lib/prisma.js');
const { setSigningKey } = await import('../src/lib/signing.js');
const { encryptField } = await import('../src/lib/crypto.js');
const billing = await import('../src/billing/billing.service.js');
const { razorpay, verifyWebhookSignature } = await import('../src/billing/gateway.js');

// A fake shop ERP: records what the control plane tells it.
const erpCalls: { method: string; path: string; body: unknown }[] = [];
const MPIN_HASH = '$2b$10$abcdefghijklmnopqrstuuJ6gQ0Z3n8qkq1t3Gm2y2yO8h7bqH6C2';
let erpTenants = 0;
const realFetch = globalThis.fetch;
vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
  const u = new URL(String(input));
  if (u.host === 'graph.facebook.com') {
    const b = JSON.parse(String(init?.body ?? '{}'));
    whatsapp.push(b.template?.name);
    return new Response('{}', { status: 200 });
  }
  if (u.host !== 'erp.test') return realFetch(input, init);
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  erpCalls.push({ method: init?.method ?? 'GET', path: u.pathname, body });
  const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200 });
  if (u.pathname.endsWith('/internal/tenants')) return ok({ tenantId: ++erpTenants + 100, slug: body.slug });
  if (u.pathname.endsWith('/entitlements')) return ok({ applied: true });
  if (u.pathname.endsWith('/login-link')) return ok({ code: 'handoff-code' });
  if (u.pathname.endsWith('/availability')) return ok({ slugFree: true });
  return ok({});
});

// WhatsApp messages to shop owners (template names); nothing is emailed.
const whatsapp: string[] = [];
process.env.WA_PLATFORM_PHONE_NUMBER_ID = 'test-number';
process.env.WA_PLATFORM_ACCESS_TOKEN = 'test-token';

const run = Date.now() % 100000;

describe.skipIf(!url)('control plane billing with PostgreSQL', () => {
  let clientId: number;

  beforeAll(async () => {
    setSigningKey(generateKeyPairSync('ed25519').privateKey);
    const plan = await prisma.plan.findFirst({ where: { code: 'business', isCurrent: true } });
    const client = await prisma.client.create({
      data: {
        slug: `it-shop-${run}`,
        shopName: 'IT Shop',
        ownerName: 'Owner',
        mobile: `98${String(run).padStart(8, '0')}`,
        state: 'Tamil Nadu',
        mpinHash: MPIN_HASH,
        planId: plan!.id,
        branches: 3,
        cycle: 'monthly',
        signupToken: `tok-${run}`,
      },
    });
    clientId = client.id;
  });

  afterAll(async () => {
    await prisma.receipt.deleteMany({ where: { clientId } });
    await prisma.client.delete({ where: { id: clientId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('signup: first payment through the mandate creates the shop once', async () => {
    const c = await prisma.client.findUniqueOrThrow({ where: { id: clientId }, include: { plan: true } });
    const start = await billing.startFirstPayment(c, 'http://site/return');
    expect(start.receipt.amount).toBe(3098);
    expect(start.autopay).toBe(true);
    const mandateId = (await prisma.client.findUniqueOrThrow({ where: { id: clientId } })).mandateId!;

    const ev = { eventId: `e1-${run}`, type: 'mock', kind: 'payment_success' as const, receiptNumber: start.receipt.number, mandateId, gatewayRef: 'p1' };
    await billing.handleGatewayEvent('mock', { eventId: `m-${run}`, type: 'mock', kind: 'mandate_active', mandateId });
    await billing.handleGatewayEvent('mock', ev);
    expect(await billing.handleGatewayEvent('mock', ev)).toEqual({ duplicate: true }); // same event twice

    const after = await prisma.client.findUniqueOrThrow({ where: { id: clientId } });
    expect(after.status).toBe('active');
    expect(after.mandateStatus).toBe('active');
    expect(after.mpinHash).toBeNull();
    const created = erpCalls.filter((c) => c.path.endsWith('/internal/tenants'));
    expect(created).toHaveLength(1);
    expect(created[0].body).toMatchObject({ slug: `it-shop-${run}`, ownerMobile: after.mobile, ownerMpinHash: MPIN_HASH });
    expect(created[0].body).not.toHaveProperty('ownerEmail');
    expect(created[0].body).not.toHaveProperty('ownerPasswordHash');
  });

  it('renewal: notice a day before, debit on the day; failures retry 1/3/7 then read-only', async () => {
    const c = await prisma.client.findUniqueOrThrow({ where: { id: clientId } });
    const due = c.nextChargeOn!;
    const at = (days: number, hour = 6) => new Date(due.getTime() + days * 86_400_000 + hour * 3_600_000);

    await billing.runBillingCycle(at(-1));
    let r = await prisma.receipt.findFirstOrThrow({ where: { clientId, kind: 'renewal' } });
    expect(r.status).toBe('notice_sent');
    expect(whatsapp).toContain('pe_predebit_notice');

    // The owner's bank refuses every debit from now on.
    await prisma.client.update({ where: { id: clientId }, data: { mandateId: 'mock_fail_x' } });
    await billing.runBillingCycle(at(0));
    r = await prisma.receipt.findUniqueOrThrow({ where: { id: r.id } });
    expect(r.status).toBe('failed');
    expect((await prisma.client.findUniqueOrThrow({ where: { id: clientId } })).status).toBe('past_due');
    expect(whatsapp).toContain('pe_payment_failed');

    for (const d of [1, 3, 7]) await billing.runBillingCycle(at(d));
    r = await prisma.receipt.findUniqueOrThrow({ where: { id: r.id } });
    expect(r.attempts).toBe(4);
    expect(r.nextRetryOn).toBeNull();

    await billing.runBillingCycle(at(10));
    expect((await prisma.client.findUniqueOrThrow({ where: { id: clientId } })).status).toBe('past_due'); // still in grace
    await billing.runBillingCycle(at(11));
    expect((await prisma.client.findUniqueOrThrow({ where: { id: clientId } })).status).toBe('read_only');
    const pushes = erpCalls.filter((c) => c.path.endsWith('/entitlements')).map((c) => (c.body as { payload: { status: string } }).payload.status);
    expect(pushes.at(-1)).toBe('read_only');

    // Paid by the link: back to active, next period starts.
    await billing.markPaid(r.id, 'link-pay');
    const back = await prisma.client.findUniqueOrThrow({ where: { id: clientId } });
    expect(back.status).toBe('active');
    expect(back.nextChargeOn!.getTime()).toBeGreaterThan(due.getTime());
  });

  it('branch added mid-period: charged on the next debit, limit raised now', async () => {
    const before = await prisma.client.findUniqueOrThrow({ where: { id: clientId } });
    const out = await billing.changeSubscription(clientId, { branches: 4 }, null);
    expect(out.adjustment).toBeGreaterThan(0);
    expect(out.nextCharge).toBe(3697 + before.pendingAdjustment + out.adjustment);
    const last = erpCalls.filter((c) => c.path.endsWith('/entitlements')).at(-1)!;
    expect((last.body as { payload: { maxBranches: number } }).payload.maxBranches).toBe(4);
  });

  it('Razorpay webhooks are refused without the right signature', async () => {
    await prisma.gatewayConfig.upsert({
      where: { gateway: 'razorpay' },
      update: { keyId: 'rzp_test_x', keySecretEnc: encryptField('secret'), webhookSecretEnc: encryptField('whsec') },
      create: { gateway: 'razorpay', keyId: 'rzp_test_x', keySecretEnc: encryptField('secret'), webhookSecretEnc: encryptField('whsec') },
    });
    const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', amount: 100, notes: {} } } } });
    const good = createHmac('sha256', 'whsec').update(raw).digest('hex');
    expect(await verifyWebhookSignature('razorpay', raw, { 'x-razorpay-signature': good })).toBe(true);
    expect(await verifyWebhookSignature('razorpay', raw + ' ', { 'x-razorpay-signature': good })).toBe(false);
    expect(razorpay.verifyWebhook(raw, {})).toBe(false);
  });
});
