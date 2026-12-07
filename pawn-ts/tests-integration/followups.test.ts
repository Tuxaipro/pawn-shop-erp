import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

const { basePrisma, prisma } = await import('../src/lib/prisma.js');
const { runWithTenant } = await import('../src/lib/tenant-context.js');
const { refreshCommodityIdCache } = await import('../src/lib/interest.js');
const { setEmailTransport } = await import('../src/lib/email.js');
const { pawnTicketPdf } = await import('../src/lib/pawn-ticket-pdf.js');
const notifications = await import('../src/modules/notifications/notification.service.js');
const { notifyLoanEvent } = await import('../src/modules/notifications/notification-events.js');
const { queueInterestDueReminders } = await import('../src/modules/notifications/daily-jobs.js');
const settings = await import('../src/modules/settings/organization.service.js');
const upi = await import('../src/modules/upi/upi.service.js');
const auth = await import('../src/modules/auth/auth.service.js');

const run = `${Date.now()}`;

describe.skipIf(!url)('Email, ticket PDF, statement matching, sub-domains (PostgreSQL)', () => {
  let tenantId: number;
  let branchId: number;
  let loanId: bigint;
  let customerId: bigint;
  let staffId: number;
  const slug = `fu-${run}`;
  const inShop = <T>(fn: () => Promise<T>) => runWithTenant(tenantId, fn);
  const sent: Array<{ to: string; subject: string; text: string; attachments?: { filename: string; content: Buffer }[] }> = [];
  const today = new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    setEmailTransport({
      async send(_config, msg) {
        sent.push(msg);
        return { ok: true, id: `m${sent.length}` };
      },
    });
    tenantId = (await basePrisma.tenant.create({ data: { name: 'Follow-up shop', slug } })).id;
    await inShop(async () => {
      await prisma.organizationSettings.create({ data: { companyName: 'Kabilan Pawn Shop', moduleNotificationsEnabled: true } });
      branchId = (await prisma.branch.create({ data: { code: 'MAIN', name: 'Main', state: 'TN', licenceNo: 'TN/PB/42' } })).id;
      const gold = await prisma.commodityMainCategory.create({ data: { nameEn: 'Gold', nameTa: 'தங்கம்' } });
      const sub = await prisma.commoditySubCategory.create({ data: { commodityTypeId: gold.id, nameEn: 'Chain' } });
      const item = await prisma.commoditySubItem.create({ data: { commodityTypeId: gold.id, subCategoryId: sub.id, nameEn: 'Chain' } });
      await refreshCommodityIdCache();
      await notifications.ensureDefaultTemplates();
      staffId = (await prisma.user.create({ data: { email: `fu-${run}@t.local`, name: 'Priya', passwordHash: 'x', role: 'CASHIER', branchId } })).id;
      const c = await prisma.customer.create({
        data: { customerId: 7n, name: 'Meena', fatherHusbandName: 'Raju', address1: '9 Car St', city: 'Salem', mobileNo: '9811122233', email: 'meena@example.in', preferredLanguage: 'hi' },
      });
      customerId = c.id;
      const loan = await prisma.loan.create({
        data: {
          customerId: c.id,
          invoiceNo: 20001n,
          loanDate: new Date(`${today}T00:00:00Z`),
          loanCondition: 2,
          loanCustomerType: 1,
          commodityTypeId: gold.id,
          netWeightGold: 8.5,
          loanAmount: 23000,
          loanAmountWords: 'Twenty three thousand Rupees only',
          interest: 2,
          renewalDate: new Date(Date.now() + 7 * 86_400_000),
          branchId,
          items: { create: [{ itemId: item.id, subCategoryId: sub.id, purityId: 1, noOfItems: 1, grossWeight: 8.6, netWeight: 8.5 }] },
        },
      });
      loanId = loan.id;
    });
  });

  afterAll(async () => {
    setEmailTransport(null);
    if (!tenantId) return;
    for (const m of ['loanPartPayment', 'journalLine', 'journalEntry', 'auditLog', 'paymentIntent', 'notification', 'notificationTemplate', 'loanItem', 'loan', 'customer', 'commoditySubItem', 'commoditySubCategory', 'commodityMainCategory', 'organizationSettings', 'user', 'branch'] as const) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (basePrisma as any)[m].deleteMany({ where: { tenantId } }).catch(() => undefined);
    }
    await basePrisma.tenant.delete({ where: { id: tenantId } }).catch(() => undefined);
    await basePrisma.$disconnect();
  });

  it('pawn ticket PDF: a real PDF with no customer mobile in clear', async () => {
    const pdf = await inShop(() => pawnTicketPdf(loanId));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2000);
    expect(pdf.toString('latin1')).not.toContain('9811122233');
  });

  it('email copies: nothing while email is off; queued with subject in the customer language and the ticket attached', async () => {
    await inShop(async () => {
      await notifyLoanEvent('loan_created', loanId);
      expect(await prisma.notification.count({ where: { channel: 'email' } })).toBe(0);

      await settings.updateEmailSettings({ enabled: true, from: 'shop@example.in' });
      await notifyLoanEvent('loan_created', loanId);
      const mail = await prisma.notification.findFirstOrThrow({ where: { channel: 'email' } });
      expect(mail.status).toBe('pending');
      expect(mail.recipient).toBe('meena@example.in');
      expect(mail.subject).toBe('आपकी गिरवी पर्ची 20001');

      const r = await notifications.processPendingEmails();
      expect(r.sent).toBe(1);
      expect(sent[0]!.to).toBe('meena@example.in');
      expect(sent[0]!.attachments?.[0]?.filename).toBe('pawn-ticket-20001.pdf');
      expect((await prisma.notification.findUniqueOrThrow({ where: { id: mail.id } })).status).toBe('sent');
    });
  });

  it('own SMTP needs a host and From address before mail is sent', async () => {
    await inShop(async () => {
      await settings.updateEmailSettings({ mode: 'own', smtpHost: '' });
      await notifyLoanEvent('payment_received', loanId, { amount: 500, balance: 100 });
      const mail = await prisma.notification.findFirstOrThrow({ where: { channel: 'email', templateKey: 'payment_received' } });
      expect(mail.status).toBe('skipped');
      expect(mail.error).toMatch(/Mail server/);
      await settings.updateEmailSettings({ mode: 'shared' });
    });
  });

  it('due reminder email carries the portal link', async () => {
    const old = process.env.ERP_APP_URL;
    process.env.ERP_APP_URL = 'https://{slug}.example.in';
    try {
      await inShop(async () => {
        await queueInterestDueReminders(today);
        const mail = await prisma.notification.findFirstOrThrow({ where: { channel: 'email', templateKey: 'interest_due_link' } });
        expect(mail.body).toContain(`https://${slug}.example.in/p`);
        // WhatsApp keeps the plain reminder until Meta approves the link version.
        const wa = await prisma.notification.findFirstOrThrow({ where: { channel: 'whatsapp', loanId, templateKey: { startsWith: 'interest_due' } } });
        expect(wa.templateKey).toBe('interest_due');
      });
    } finally {
      process.env.ERP_APP_URL = old;
    }
  });

  it('bank statement: matches by payment code and confirms with the UTR', async () => {
    await inShop(async () => {
      await prisma.branch.update({ where: { id: branchId }, data: { upiEnabled: true, upiVpa: 'kabilan@okaxis', upiPayeeName: 'Kabilan' } });
      const intent = await upi.createIntent({ loanId: Number(loanId), purpose: 'part_payment', amount: 1500, source: 'counter' });
      const csv = Buffer.from(
        [
          'Statement of account,,,,',
          'Txn Date,Narration,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.',
          `${today.split('-').reverse().join('/')},UPI-MEENA-meena@okicici-633112345678-${intent.refCode},0000633112345678,,"1,500.00"`,
          `${today.split('-').reverse().join('/')},UPI-OTHER-x@ok-633100000009-HELLO,,,"700.00"`,
        ].join('\n')
      );
      const result = await upi.matchBankStatement(csv, 'statement.csv', branchId);
      expect(result.creditsRead).toBe(2);
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0]).toMatchObject({ intentId: intent.id, how: 'ref_code', sure: true, utr: '633112345678' });
      expect(result.unmatched).toHaveLength(1);

      const done = await upi.confirmMatches([{ intentId: intent.id, utr: '633112345678' }], { id: staffId, branchIds: [branchId] });
      expect(done.results).toEqual([{ intentId: intent.id, ok: true }]);
      expect((await prisma.paymentIntent.findUniqueOrThrow({ where: { id: intent.id } })).status).toBe('confirmed');

      // The same statement again: the UTR is used, nothing left to match.
      const again = await upi.matchBankStatement(csv, 'statement.csv', branchId);
      expect(again.matches).toHaveLength(0);
    });
  });

  it("sub-domains: a shop's address only signs in its own staff", async () => {
    const old = process.env.ERP_APP_URL;
    process.env.ERP_APP_URL = 'https://{slug}.example.in';
    try {
      expect(await auth.hostShopInfo(slug)).toEqual({ slug, name: 'Kabilan Pawn Shop', languages: ['en', 'ta'] });
      expect(await auth.hostShopInfo('no-such-shop')).toBeNull();
      // admin@pawn.local belongs to another shop (the seed shop), so this shop's address refuses it.
      await expect(auth.login('admin@pawn.local', 'admin123', slug)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    } finally {
      process.env.ERP_APP_URL = old;
    }
  });
});
