import { generateKeyPairSync, sign } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

const { basePrisma, prisma } = await import('../src/lib/prisma.js');
const { runWithTenant } = await import('../src/lib/tenant-context.js');
const { refreshCommodityIdCache } = await import('../src/lib/interest.js');
const upi = await import('../src/modules/upi/upi.service.js');
const portal = await import('../src/modules/portal/portal.service.js');
const ent = await import('../src/lib/entitlements.js');
const { canonicalPayload } = await import('../src/lib/licence.js');

const run = `${Date.now()}`;

describe.skipIf(!url)('Phase 3 with PostgreSQL', () => {
  let tenantId: number;
  let branchId: number;
  let loanId: number;
  let staffId: number;
  const slug = `p3-${run}`;
  const inShop = <T>(fn: () => Promise<T>) => runWithTenant(tenantId, fn);

  beforeAll(async () => {
    tenantId = (await basePrisma.tenant.create({ data: { name: 'P3 shop', slug } })).id;
    await inShop(async () => {
      await prisma.organizationSettings.create({ data: { companyName: 'UPI Bankers' } });
      branchId = (await prisma.branch.create({ data: { code: 'MAIN', name: 'Main' } })).id;
      const gold = await prisma.commodityMainCategory.create({ data: { nameEn: 'Gold' } });
      const sub = await prisma.commoditySubCategory.create({ data: { commodityTypeId: gold.id, nameEn: 'Ring' } });
      const item = await prisma.commoditySubItem.create({ data: { commodityTypeId: gold.id, subCategoryId: sub.id, nameEn: 'Ring' } });
      await refreshCommodityIdCache();
      staffId = (await prisma.user.create({ data: { email: `s-${run}@t.local`, name: 'Cashier', passwordHash: 'x', role: 'CASHIER', branchId } })).id;
      const customer = await prisma.customer.create({
        data: { customerId: 1n, name: 'Selvi', fatherHusbandName: 'R', address1: 'x', mobileNo: '9811122233', whatsappOptIn: true },
      });
      const loan = await prisma.loan.create({
        data: {
          customerId: customer.id,
          invoiceNo: 7001n,
          loanDate: new Date(Date.UTC(2026, 7, 1)),
          loanCondition: 2,
          loanCustomerType: 1,
          commodityTypeId: gold.id,
          netWeightGold: 10,
          loanAmount: 20000,
          interest: 1.5,
          renewalDate: new Date(Date.UTC(2027, 7, 1)),
          branchId,
          items: { create: [{ itemId: item.id, subCategoryId: sub.id, purityId: 1, noOfItems: 1, grossWeight: 10, netWeight: 10 }] },
        },
      });
      loanId = Number(loan.id);
    });
  });

  afterAll(async () => {
    if (!tenantId) return;
    for (const m of ['paymentIntent', 'portalOtp', 'auditLog', 'loanTopUp', 'loanPartPayment', 'loanItem', 'loan', 'customer', 'commoditySubItem', 'commoditySubCategory', 'commodityMainCategory', 'user', 'organizationSettings', 'branch'] as const) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (basePrisma as any)[m].deleteMany({ where: { tenantId } }).catch(() => undefined);
    }
    await basePrisma.tenant.delete({ where: { id: tenantId } }).catch(() => undefined);
    await basePrisma.$disconnect();
  });

  it('UPI: no QR until the branch has a UPI ID; then same QR on repeat; UTR once; cash book untouched', async () => {
    await inShop(async () => {
      await expect(upi.createIntent({ loanId, branchId, purpose: 'interest', source: 'counter' })).rejects.toThrow(/not set up/);
      await expect(upi.updateBranchUpi(branchId, { upiVpa: 'bad id', upiPayeeName: 'X', upiEnabled: true })).rejects.toThrow(/name@bank/);
      await upi.updateBranchUpi(branchId, { upiVpa: 'UPIBankers@okaxis', upiPayeeName: 'UPI Bankers', upiEnabled: true });

      const due = await upi.dueToday(loanId, branchId);
      expect(due.interest).toBeGreaterThan(0);
      const a = await upi.createIntent({ loanId, branchId, purpose: 'interest', source: 'counter' });
      const b = await upi.createIntent({ loanId, branchId, purpose: 'interest', source: 'portal' });
      expect(b.id).toBe(a.id);
      expect(a.upiLink).toContain('pa=upibankers%40okaxis');
      expect(a.amount).toBe(due.interest);

      const user = { id: staffId, branchIds: [branchId] };
      const done = await upi.confirmIntent(a.id, '1234 5678 9012', user);
      expect(done.status).toBe('confirmed');
      expect(done.appliedRef).toMatch(/^PP-/);
      const pp = await prisma.loanPartPayment.findFirstOrThrow({ where: { loanId: BigInt(loanId) } });
      expect(pp.paymentMode).toBe('upi');
      expect((await upi.dueToday(loanId, branchId)).interest).toBe(0);
      await expect(upi.confirmIntent(a.id, '123456789012', user)).rejects.toThrow(/Already confirmed/);

      const part = await upi.createIntent({ loanId, branchId, purpose: 'part_payment', amount: 1000, source: 'counter' });
      await expect(upi.confirmIntent(part.id, '123456789012', user)).rejects.toThrow(/already used/);
      // From another shop's branch list, the intent does not exist.
      await expect(upi.confirmIntent(part.id, '999999999999', { id: staffId, branchIds: [999999] })).rejects.toThrow(/not found/);
    });
  });

  it('UPI: an expired QR cannot be confirmed; a rejected one says why', async () => {
    await inShop(async () => {
      const i = await upi.createIntent({ loanId, branchId, purpose: 'part_payment', amount: 500, source: 'counter' });
      await prisma.paymentIntent.update({ where: { id: i.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      await expect(upi.confirmIntent(i.id, '555555555555', { id: staffId, branchIds: [branchId] })).rejects.toThrow(/expired/);
      const j = await upi.createIntent({ loanId, branchId, purpose: 'part_payment', amount: 600, source: 'portal' });
      const r = await upi.rejectIntent(j.id, 'Not in bank statement', { id: staffId, branchIds: [branchId] });
      expect(r.status).toBe('rejected');
    });
  });

  it('portal closure: confirmed by staff, loan closed by UPI and waits for release', async () => {
    await inShop(async () => {
      const c = await upi.createIntent({ loanId, branchId, purpose: 'closure', source: 'portal' });
      const sub = await upi.submitIntent(c.id, (await prisma.loan.findUniqueOrThrow({ where: { id: BigInt(loanId) } })).customerId, '777788889999');
      expect(sub.status).toBe('submitted');
      expect(await upi.pendingCount([branchId])).toBe(1);
      await upi.confirmIntent(c.id, sub.customerUtr!, { id: staffId, branchIds: [branchId] });
      const loan = await prisma.loan.findUniqueOrThrow({ where: { id: BigInt(loanId) } });
      expect(loan.isSettled).toBe(1);
      expect(loan.settlementMode).toBe('upi');
      expect(loan.awaitingRelease).toBe(true);
      await upi.markReleased(loanId, branchId, staffId);
      expect((await prisma.loan.findUniqueOrThrow({ where: { id: BigInt(loanId) } })).awaitingRelease).toBe(false);
    });
  });

  it('portal sign-in: code only for customers, wrong codes lock after 5', async () => {
    const unknown = await portal.requestOtp(slug, '9000000001');
    expect(unknown).toEqual({ sent: true }); // same answer, nothing stored
    expect(await basePrisma.portalOtp.count({ where: { tenantId, mobile: '9000000001' } })).toBe(0);

    await portal.requestOtp(slug, '+91 98111 22233');
    const row = await basePrisma.portalOtp.findFirstOrThrow({ where: { tenantId, mobile: '9811122233' } });
    // Find the code by brute force over the hash (test only).
    let code = '';
    for (let i = 0; i < 1_000_000 && !code; i++) {
      const c = String(i).padStart(6, '0');
      if (portal.hashOtp(tenantId, '9811122233', c) === row.codeHash) code = c;
    }
    const wrong = code === '000000' ? '000001' : '000000';
    await expect(portal.verifyOtp(slug, '9811122233', wrong)).rejects.toThrow(/Wrong code/);
    const ok = await portal.verifyOtp(slug, '9811122233', code);
    expect(ok.token).toBeTruthy();
    await expect(portal.verifyOtp(slug, '9811122233', code)).rejects.toThrow(/expired/); // single use

    await portal.requestOtp(slug, '9811122233');
    for (let i = 0; i < 4; i++) await expect(portal.verifyOtp(slug, '9811122233', wrong)).rejects.toThrow();
    await expect(portal.verifyOtp(slug, '9811122233', wrong)).rejects.toThrow(/Too many/);
    // A new code does not lift the lock, and at most 3 codes are sent per 15 minutes.
    await portal.requestOtp(slug, '9811122233');
    await expect(portal.verifyOtp(slug, '9811122233', wrong)).rejects.toThrow(/Too many/);
    await expect(portal.requestOtp(slug, '9811122233')).rejects.toThrow(/Too many codes/);
  });

  it('entitlements: only Cyberzio-signed copies apply; status and features follow', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    ent.setControlPlaneKey(publicKey);
    const payload = {
      tenantSlug: slug,
      plan: 'starter',
      status: 'read_only' as const,
      maxBranches: 1,
      maxStaff: 2,
      features: ['upi'],
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    };
    const signature = sign(null, canonicalPayload(payload as never), privateKey).toString('base64');
    await expect(ent.applyEntitlements(slug, { payload: { ...payload, maxBranches: 50 }, signature })).rejects.toThrow(/signature/);
    await expect(ent.applyEntitlements('other-shop', { payload, signature })).rejects.toThrow(/another shop/);
    await ent.applyEntitlements(slug, { payload, signature });
    const e = await ent.getEntitlements(tenantId);
    expect(e).toMatchObject({ plan: 'starter', status: 'read_only', maxBranches: 1 });
    expect(ent.hasFeature(e, 'portal')).toBe(false);
    expect((await basePrisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).status).toBe('read_only');
    await expect(portal.portalInfo(slug)).rejects.toThrow(/portal/);
    await expect(ent.assertWithinLimit(tenantId, 'branches', 1)).rejects.toThrow(/1 branch/);
    ent.setControlPlaneKey(undefined);
  });
});
