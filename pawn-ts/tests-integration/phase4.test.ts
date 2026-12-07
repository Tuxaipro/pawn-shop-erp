import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

const { basePrisma, prisma } = await import('../src/lib/prisma.js');
const { runWithTenant } = await import('../src/lib/tenant-context.js');
const { refreshCommodityIdCache } = await import('../src/lib/interest.js');
const vault = await import('../src/modules/vault/vault.service.js');
const gst = await import('../src/modules/gst/gst.service.js');
const tally = await import('../src/modules/gst/tally.service.js');
const registers = await import('../src/modules/registers/registers.service.js');
const masters = await import('../src/modules/masters/master.service.js');
const { ApprovalRequiredError } = await import('../src/modules/approvals/approval.service.js');

const run = `${Date.now()}`;
const owner = { actor: { userId: 1, role: 'SUPER_ADMIN' as const } };

describe.skipIf(!url)('Phase 4 with PostgreSQL', () => {
  let tenantId: number;
  let branchId: number;
  let loanA: bigint;
  let loanB: bigint;
  let goldId: number;
  let cashierId: number;
  const inShop = <T>(fn: () => Promise<T>) => runWithTenant(tenantId, fn);
  const today = new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    tenantId = (await basePrisma.tenant.create({ data: { name: 'P4 shop', slug: `p4-${run}` } })).id;
    await inShop(async () => {
      await prisma.organizationSettings.create({ data: { companyName: 'Kabilan Pawn Shop' } });
      branchId = (await prisma.branch.create({ data: { code: 'MAIN', name: 'Main', state: 'TN' } })).id;
      const gold = await prisma.commodityMainCategory.create({ data: { nameEn: 'Gold', nameTa: 'தங்கம்' } });
      goldId = gold.id;
      const sub = await prisma.commoditySubCategory.create({ data: { commodityTypeId: gold.id, nameEn: 'Ring' } });
      const item = await prisma.commoditySubItem.create({ data: { commodityTypeId: gold.id, subCategoryId: sub.id, nameEn: 'Ring', nameTa: 'மோதிரம்', names: { ml: 'മോതിരം' } } });
      await refreshCommodityIdCache();
      cashierId = (await prisma.user.create({ data: { email: `c-${run}@t.local`, name: 'Priya', passwordHash: 'x', role: 'CASHIER', branchId } })).id;
      const customer = await prisma.customer.create({
        data: { customerId: 1n, name: 'R. Murugan', fatherHusbandName: 'Raman', address1: '4 Car St', city: 'Salem', mobileNo: '9811122233', aadhaarLast4: '4821' },
      });
      const mk = (invoiceNo: bigint) =>
        prisma.loan.create({
          data: {
            customerId: customer.id,
            invoiceNo,
            loanDate: new Date(`${today}T00:00:00Z`),
            loanCondition: 2,
            loanCustomerType: 1,
            commodityTypeId: gold.id,
            netWeightGold: 22.4,
            loanAmount: 50000,
            advanceInterestAmount: 750,
            interest: 1.5,
            renewalDate: new Date(Date.UTC(2027, 10, 1)),
            branchId,
            items: { create: [{ itemId: item.id, subCategoryId: sub.id, purityId: 1, noOfItems: 2, grossWeight: 23, netWeight: 22.4 }] },
          },
        });
      loanA = (await mk(10431n)).id;
      loanB = (await mk(10432n)).id;
    });
  });

  afterAll(async () => {
    if (!tenantId) return;
    for (const m of ['taxInvoiceLine', 'taxInvoice', 'taxCode', 'tallyLedgerMap', 'vaultCheckScan', 'vaultCheck', 'vaultMovement', 'vaultPacket', 'approvalRequest', 'approvalRule', 'notification', 'taxDeclaration', 'auditLog', 'loanTopUp', 'loanPartPayment', 'loanItem', 'loan', 'customer', 'commoditySubItem', 'commoditySubCategory', 'commodityMainCategory', 'user', 'organizationSettings', 'branch'] as const) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (basePrisma as any)[m].deleteMany({ where: { tenantId } }).catch(() => undefined);
    }
    await basePrisma.tenant.delete({ where: { id: tenantId } }).catch(() => undefined);
    await basePrisma.$disconnect();
  });

  it('packets: one per loan, numbered per branch, opaque QR on the loan', async () => {
    await inShop(async () => {
      const a = await prisma.$transaction((tx) => vault.ensurePacket(tx, loanA, 1, 'B-12'));
      const again = await prisma.$transaction((tx) => vault.ensurePacket(tx, loanA, 1));
      const b = await prisma.$transaction((tx) => vault.ensurePacket(tx, loanB, 1));
      expect(a.code).toBe('PKT-MAIN-000001');
      expect(again.id).toBe(a.id);
      expect(b.code).toBe('PKT-MAIN-000002');
      expect((await prisma.loan.findUnique({ where: { id: loanA } }))!.qrCode).toBe('PKT-MAIN-000001');
      const found = await vault.lookup('10431', branchId);
      expect(found).toMatchObject({ code: 'PKT-MAIN-000001', lockerNo: 'B-12', status: 'in_vault', receiptNo: 10431 });
      const s = await vault.summary(branchId);
      expect(s.goldPackets).toBe(2);
      expect(s.goldWeight).toBeCloseTo(44.8);
    });
  });

  it('release: closed loan only, matching scan, ID check, owner OK for staff', async () => {
    await inShop(async () => {
      await expect(vault.release({ scan: 'PKT-MAIN-000001', idChecked: true, branchId }, owner)).rejects.toThrow(/still open/);
      await prisma.loan.update({ where: { id: loanA }, data: { isSettled: 1, loanSettledDate: new Date() } });
      await vault.onLoanEvent(loanA, 'closed', 1);
      expect((await vault.lookup('PKT-MAIN-000001', branchId)).status).toBe('release_pending');

      await expect(vault.release({ scan: 'PKT-MAIN-000002', loanId: Number(loanA), idChecked: true, branchId }, owner)).rejects.toThrow(/belongs to receipt 10432/);
      await expect(vault.release({ scan: 'PKT-MAIN-000001', idChecked: false, branchId }, owner)).rejects.toThrow(/ID/);
      await expect(
        vault.release({ scan: 'PKT-MAIN-000001', idChecked: true, branchId }, { actor: { userId: cashierId, role: 'CASHIER' } })
      ).rejects.toBeInstanceOf(ApprovalRequiredError);

      const r = await vault.release({ scan: 'PKT-MAIN-000001', loanId: Number(loanA), idChecked: true, branchId }, { ...owner, approved: true });
      expect(r.status).toBe('released');
      await expect(vault.release({ scan: 'PKT-MAIN-000001', idChecked: true, branchId }, owner)).rejects.toThrow(/already left/);
    });
  });

  it('stock check finds missing, extra and wrong-locker packets', async () => {
    await inShop(async () => {
      await vault.updatePacket('PKT-MAIN-000002', branchId, { lockerNo: 'A-03' }, 1);
      const c = await vault.startCheck(branchId, 1);
      expect(c.expected).toBe(1);
      const scan = await vault.scanInCheck(c.id, branchId, { scan: 'PKT-MAIN-000002', lockerNo: 'C-07' });
      expect(scan.result).toBe('wrong_locker');
      const extra = await vault.scanInCheck(c.id, branchId, { scan: 'PKT-MAIN-000001' });
      expect(extra.result).toBe('should_not_be_here:released');
      const done = await vault.finishCheck(c.id, branchId, 1);
      expect(done).toMatchObject({ status: 'done', expected: 1, found: 1 });
      expect(done.wrongLocker).toHaveLength(1);
      expect(done.extra).toHaveLength(1);
      expect(done.missing).toHaveLength(0);
    });
  });

  it('GST: GSTIN checked, numbering per financial year, CGST/SGST vs IGST, cancel, GSTR-1', async () => {
    await inShop(async () => {
      await expect(gst.updateGstSettings(branchId, { enabled: true })).rejects.toThrow(/GSTIN/);
      await expect(gst.updateGstSettings(branchId, { gstin: '33ABCDE1234F1Z5' })).rejects.toThrow(/not valid/);
      const s = await gst.updateGstSettings(branchId, { gstin: '33abcde1234f1z7', enabled: true });
      expect(s).toMatchObject({ enabled: true, branch: { gstin: '33ABCDE1234F1Z7', stateCode: '33' } });
      const codes = await gst.listTaxCodes();
      const svc = codes.find((c) => c.code === 'SERVICE_CHARGE')!;
      const goldCode = codes.find((c) => c.code === 'AUCTION_GOLD')!;

      const i1 = await gst.createInvoice({ branchId, invoiceDate: today, buyerName: 'Walk-in', lines: [{ taxCodeId: svc.id, amount: 1000 }] }, 1);
      expect(i1).toMatchObject({ supplyType: 'intra', cgst: 90, sgst: 90, igst: 0, total: 1180 });
      const i2 = await gst.createInvoice(
        { branchId, invoiceDate: today, buyerName: 'Lakshmi Jewellers', buyerGstin: '29ABCDE1234F1ZW', inclusive: true, lines: [{ taxCodeId: goldCode.id, amount: 51500, qty: 10 }] },
        1
      );
      expect(i2).toMatchObject({ supplyType: 'inter', placeOfSupply: '29', taxable: 50000, igst: 1500, total: 51500 });
      expect(i1.invoiceNo.endsWith('/0001')).toBe(true);
      expect(i2.invoiceNo.endsWith('/0002')).toBe(true);
      await gst.cancelInvoice(i1.id, branchId, 'Wrong buyer name');
      const month = today.slice(0, 7);
      const r = await gst.gstr1(branchId, month);
      expect(r.b2b).toHaveLength(1);
      expect(r.b2b[0]).toMatchObject({ gstin: '29ABCDE1234F1ZW', rate: 3, taxable: 50000, igst: 1500 });
      expect(r.b2cs).toHaveLength(0);
      expect(r.docs).toMatchObject({ total: 2, cancelled: 1 });
      expect(gst.toCsv([{ a: '=HYPERLINK("x")', b: 1 }])).toContain(`"'=HYPERLINK(""x"")"`);
    });
  });

  it('Tally: vouchers from the records, balanced, with the shop ledger names', async () => {
    await inShop(async () => {
      await tally.saveLedgerMap(branchId, [{ key: 'cash', ledgerName: 'Cash in Shop', parentGroup: 'Cash-in-Hand' }]);
      const v = await tally.buildVouchers(branchId, today, today);
      const ln = v.find((x) => x.number === 'LN-10432')!;
      expect(ln.type).toBe('Payment');
      expect(ln.lines).toEqual(
        expect.arrayContaining([
          { ledger: 'Gold Loans to Customers', amount: 50000 },
          { ledger: 'Cash in Shop', amount: -49250 },
          { ledger: 'Interest on Gold Loans', amount: -750 },
        ])
      );
      const { xml, count } = await tally.vouchersXml(branchId, today, today);
      expect(count).toBeGreaterThanOrEqual(2);
      expect(xml).toContain('<VOUCHERNUMBER>LN-10431</VOUCHERNUMBER>');
      expect(await tally.mastersXml(branchId)).toContain('<LEDGER NAME="Cash in Shop" ACTION="Create">');
      expect((await tally.dayBookXlsx(branchId, today, today)).length).toBeGreaterThan(1000);
    });
  });

  it('registers: pledge register in the state language; licence reminder; interest cap', async () => {
    await inShop(async () => {
      const r = await registers.registerRows(branchId, 'TN', 'pledge_register', today, today);
      expect(r.rows).toHaveLength(2);
      expect(r.rows[0]).toMatchObject({ sl: 1, receiptNo: 10431, customerName: 'R. Murugan', articles: 'மோதிரம் × 2', netWeight: 22.4, loanAmount: 50000 });
      expect(r.totals.loanAmount).toBe(100000);
      const kl = await registers.registerRows(branchId, 'KL', 'pledge_register', today, today);
      expect(kl.rows[0]!.articles).toBe('മോതിരം × 2');
      expect((await registers.registerXlsx(branchId, 'TN', 'pledge_register', today, today)).length).toBeGreaterThan(1000);

      const soon = new Date(Date.now() + 30 * 86400000);
      await prisma.branch.update({ where: { id: branchId }, data: { licenceNo: 'TN/PB/123', licenceExpiry: soon } });
      const rem = await registers.licenceReminders();
      expect(rem[0]).toMatchObject({ branchId, licenceNo: 'TN/PB/123' });
      expect(rem[0]!.daysLeft).toBeLessThanOrEqual(30);

      await prisma.branch.update({ where: { id: branchId }, data: { interestCapMonthly: 1.25 } });
      await expect(
        masters.createSlab({ branchId, commodityTypeId: goldId, minAmount: 0, maxAmount: 100000, taxPercentageGenCus: 2, taxPercentageOtherShop: 1 })
      ).rejects.toThrow(/above the legal maximum of 1.25%/);
    });
  });
});
