import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.WA_PLATFORM_PHONE_NUMBER_ID = '100';
process.env.WA_PLATFORM_ACCESS_TOKEN = 'test-token';

const { basePrisma, prisma } = await import('../src/lib/prisma.js');
const { runWithTenant } = await import('../src/lib/tenant-context.js');
const { setWhatsAppProvider } = await import('../src/modules/notifications/whatsapp-provider.js');
const { queueMessage, processPendingNotifications, ensureDefaultTemplates } = await import(
  '../src/modules/notifications/notification.service.js'
);
const { setRates, getRateMap } = await import('../src/modules/rates/rate.service.js');

const run = `${Date.now()}`;
const sent: Array<{ to: string; template: string; params: string[] }> = [];
let failNext = 0;
setWhatsAppProvider({
  async sendTemplate(_s, to, template, _lang, params) {
    if (failNext > 0) {
      failNext--;
      return { ok: false, error: '500 temporary' };
    }
    sent.push({ to, template, params });
    return { ok: true, messageId: `wamid.${sent.length}` };
  },
  async sendText() {
    return { ok: true, messageId: 'wamid.text' };
  },
});

describe.skipIf(!url)('Phase 1 with PostgreSQL', () => {
  let tenantId: number;
  let branchId: number;
  const inShop = <T>(fn: () => Promise<T>) => runWithTenant(tenantId, fn);
  const noon = new Date('2026-11-27T06:30:00Z'); // 12:00 IST

  beforeAll(async () => {
    tenantId = (await basePrisma.tenant.create({ data: { name: 'P1 shop', slug: `p1-${run}` } })).id;
    await inShop(async () => {
      await prisma.organizationSettings.create({ data: { companyName: 'Test Bankers', moduleNotificationsEnabled: true } });
      branchId = (await prisma.branch.create({ data: { code: 'MAIN', name: 'Main' } })).id;
      await ensureDefaultTemplates();
      await prisma.notificationTemplate.updateMany({ data: { waStatus: 'approved' } });
    });
  });

  afterAll(async () => {
    if (!tenantId) return;
    await basePrisma.notification.deleteMany({ where: { tenantId } });
    await basePrisma.notificationTemplate.deleteMany({ where: { tenantId } });
    await basePrisma.customer.deleteMany({ where: { tenantId } });
    await basePrisma.metalRate.deleteMany({ where: { tenantId } });
    await basePrisma.organizationSettings.deleteMany({ where: { tenantId } });
    await basePrisma.branch.deleteMany({ where: { tenantId } });
    await basePrisma.tenant.delete({ where: { id: tenantId } });
    await basePrisma.$disconnect();
  });

  const customer = (optIn: boolean, mobile = '9876543210') =>
    prisma.customer.create({
      data: {
        customerId: BigInt(Math.floor(Math.random() * 1e9)),
        name: 'C',
        fatherHusbandName: 'F',
        address1: 'A',
        mobileNo: mobile,
        whatsappOptIn: optIn,
      },
    });

  it('a branch rate wins over the shop-wide rate', async () => {
    await inShop(async () => {
      await setRates({ effectiveDate: '2026-11-20', branchId: null, rates: [{ purityId: 1, ratePerGram: 7000 }] });
      await setRates({ effectiveDate: '2026-11-20', branchId, rates: [{ purityId: 1, ratePerGram: 7050 }] });
      await setRates({ effectiveDate: '2026-11-20', branchId: null, rates: [{ purityId: 1, ratePerGram: 7010 }] });
      const map = await getRateMap(branchId, '2026-11-20');
      expect(map.get(1)).toBe(7050);
      expect(await prisma.metalRate.count({ where: { effectiveDate: new Date('2026-11-20') } })).toBe(2);
    });
  });

  it('skips customers who have not opted in, and says why', async () => {
    await inShop(async () => {
      const c = await customer(false);
      const n = await queueMessage({ templateKey: 'loan_closed', vars: { receipt_no: 1, date: 'x' }, customer: c, branchId });
      expect(n?.status).toBe('skipped');
      expect(n?.error).toMatch(/opted in/);
    });
  });

  it('sends opted-in messages with the shop name first, retrying after a failure', async () => {
    await inShop(async () => {
      const c = await customer(true, '98400 11111');
      const n = await queueMessage({ templateKey: 'loan_closed', vars: { receipt_no: 42, date: '2026-11-27' }, customer: c, branchId });
      expect(n?.status).toBe('pending');

      failNext = 1;
      let r = await processPendingNotifications(50, noon);
      expect(r.sent).toBe(0);
      const retry = await prisma.notification.findUnique({ where: { id: n!.id } });
      expect(retry?.status).toBe('pending');
      expect(retry?.attempts).toBe(1);
      expect(retry?.nextAttemptAt?.getTime()).toBe(noon.getTime() + 60_000);

      r = await processPendingNotifications(50, new Date(noon.getTime() + 61_000));
      expect(r.sent).toBe(1);
      expect(sent.at(-1)).toEqual({ to: '919840011111', template: 'pawn_loan_closed', params: ['Test Bankers', '42', '2026-11-27'] });
      const done = await prisma.notification.findUnique({ where: { id: n!.id } });
      expect(done?.status).toBe('sent');
      expect(done?.providerMessageId).toBe(`wamid.${sent.length}`);
    });
  });

  it('holds messages during quiet hours', async () => {
    await inShop(async () => {
      const c = await customer(true, '9840022222');
      await queueMessage({ templateKey: 'loan_closed', vars: { receipt_no: 7, date: 'x' }, customer: c, branchId });
      const night = new Date('2026-11-27T16:00:00Z'); // 21:30 IST
      const r = await processPendingNotifications(50, night);
      expect(r.deferred).toBeGreaterThan(0);
    });
  });
});
