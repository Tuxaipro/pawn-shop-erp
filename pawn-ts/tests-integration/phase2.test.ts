import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

const { basePrisma, prisma } = await import('../src/lib/prisma.js');
const { runWithTenant } = await import('../src/lib/tenant-context.js');
const imports = await import('../src/modules/imports/import.service.js');
const approvals = await import('../src/modules/approvals/approval.service.js');
await import('../src/modules/approvals/approval-executors.js');
const { refreshCommodityIdCache } = await import('../src/lib/interest.js');

const run = `${Date.now()}`;
const csv = (lines: string[]) => Buffer.from(lines.join('\n'));

describe.skipIf(!url)('Phase 2 with PostgreSQL', () => {
  let tenantId: number;
  let branchId: number;
  let ownerId: number;
  let cashierId: number;
  const inShop = <T>(fn: () => Promise<T>) => runWithTenant(tenantId, fn);

  beforeAll(async () => {
    tenantId = (await basePrisma.tenant.create({ data: { name: 'P2 shop', slug: `p2-${run}` } })).id;
    await inShop(async () => {
      await prisma.organizationSettings.create({ data: { companyName: 'Import Bankers' } });
      branchId = (await prisma.branch.create({ data: { code: 'MAIN', name: 'Main' } })).id;
      const gold = await prisma.commodityMainCategory.create({ data: { nameEn: 'Gold' } });
      const sub = await prisma.commoditySubCategory.create({ data: { commodityTypeId: gold.id, nameEn: 'Necklace' } });
      await prisma.commoditySubItem.create({ data: { commodityTypeId: gold.id, subCategoryId: sub.id, nameEn: 'Chain' } });
      await refreshCommodityIdCache();
      ownerId = (await prisma.user.create({ data: { email: `o-${run}@t.local`, name: 'Owner', passwordHash: 'x', role: 'SUPER_ADMIN' } })).id;
      cashierId = (await prisma.user.create({ data: { email: `c-${run}@t.local`, name: 'Cashier', passwordHash: 'x', role: 'CASHIER', branchId } })).id;
    });
  });

  afterAll(async () => {
    if (!tenantId) return;
    for (const m of ['approvalRequest', 'approvalRule', 'auditLog', 'bankDeposit', 'loanPartPayment', 'loanItem', 'loan', 'importRow', 'importBatch', 'customerActivity', 'customer', 'commoditySubItem', 'commoditySubCategory', 'commodityMainCategory', 'user', 'organizationSettings', 'branch'] as const) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (basePrisma as any)[m].deleteMany({ where: { tenantId } }).catch(() => undefined);
    }
    await basePrisma.tenant.delete({ where: { id: tenantId } }).catch(() => undefined);
    await basePrisma.$disconnect();
  });

  it('imports customers, loans, payments and deposits, reconciles and rolls back in order', async () => {
    await inShop(async () => {
      const c = await imports.stageImport({
        entity: 'customers', branchId, userId: ownerId, fileName: 'customers.csv',
        buffer: csv(['legacy_ref,name,mobile_no,aadhaar_no', 'L1,Lakshmi,9800000001,234567890123', 'L2,Ravi,9800000002,', 'L3,Ravi,9800000002,']),
      });
      expect(c).toMatchObject({ totalRows: 3, validRows: 2, errorRows: 1, status: 'staged' });
      const errRows = await imports.listBatchRows(c.id, { status: 'error', page: 1, limit: 10 });
      expect(errRows.items[0].rowNo).toBe(4);
      const loadedC = await imports.loadBatch(c.id, ownerId);
      expect(loadedC).toMatchObject({ status: 'loaded', loadedRows: 2, summary: { customers: 2 } });
      const lakshmi = await prisma.customer.findFirstOrThrow({ where: { legacyRef: 'L1' } });
      expect(lakshmi.aadhaarNo).toBe('');
      expect(lakshmi.aadhaarLast4).toBe('0123');
      const shown = await imports.listBatchRows(c.id, { page: 1, limit: 10 });
      expect(JSON.stringify(shown)).not.toContain('234567890123');

      const l = await imports.stageImport({
        entity: 'loans', branchId, userId: ownerId, fileName: 'loans.csv',
        buffer: csv([
          'receipt_no,loan_date,customer_ref,commodity,loan_amount,interest_rate,status,closed_date,item_category,item_name,purity,gross_weight,stone_weight',
          '501,01-04-2026,L1,gold,40000,1.5,open,,Necklace,Chain,KDM 916,10.5,0.5',
          '501,,,,,,,,Necklace,Chain,Hallmark,4,0',
          '502,2026-05-10,L2,gold,20000,1.25,closed,2026-08-01,Necklace,Chain,,6,0',
          '503,2026-05-11,L2,gold,15000,1.25,,,Necklace,Chain,,5,0',
          '504,2026-05-12,L9,gold,15000,1.25,,,Necklace,Chain,,5,0',
        ]),
      });
      expect(l).toMatchObject({ totalRows: 5, errorRows: 1 });
      const loadedL = await imports.loadBatch(l.id, ownerId);
      expect(loadedL.summary).toMatchObject({ loans: 3, openLoans: 2, closedLoans: 1, items: 4, principalLent: 75000, principalOutstanding: 55000, goldWeightOpen: 19 });
      await expect(imports.loadBatch(l.id, ownerId)).rejects.toThrow(/already loaded/);

      // the same receipts again are now duplicates
      const dup = await imports.stageImport({
        entity: 'loans', branchId, userId: ownerId, fileName: 'again.csv',
        buffer: csv(['receipt_no,loan_date,customer_ref,commodity,loan_amount,item_category,item_name,gross_weight', '501,2026-04-01,L1,gold,1,Necklace,Chain,1']),
      });
      expect(dup.errorRows).toBe(1);
      await imports.discardBatch(dup.id);

      const p = await imports.stageImport({
        entity: 'part_payments', branchId, userId: ownerId, fileName: 'pp.csv',
        buffer: csv(['receipt_no,pay_date,amount,interest_part', '501,2026-06-01,6000,1000']),
      });
      expect((await imports.loadBatch(p.id, ownerId)).summary).toMatchObject({ payments: 1, principal: 5000, interest: 1000 });
      expect(await imports.reconcile(l.id)).toMatchObject({ principalOutstanding: 50000 });

      const d = await imports.stageImport({
        entity: 'bank_deposits', branchId, userId: ownerId, fileName: 'bd.csv',
        buffer: csv(['receipt_no,bank_name,deposit_amount,deposit_date', '501,Indian Bank,35000,2026-04-03']),
      });
      expect((await imports.loadBatch(d.id, ownerId)).summary).toMatchObject({ openRepledges: 1, openRepledgeAmount: 35000 });

      await expect(imports.rollbackBatch(c.id, ownerId)).rejects.toThrow(/Roll back the loan import first/);
      await expect(imports.rollbackBatch(l.id, ownerId)).rejects.toThrow(/part payment/);
      await imports.rollbackBatch(p.id, ownerId);
      await imports.rollbackBatch(d.id, ownerId);

      // maker-checker: a cashier deleting a loan needs the owner
      const loan503 = await prisma.loan.findFirstOrThrow({ where: { invoiceNo: 503n } });
      const cashier = { actor: { userId: cashierId, role: 'CASHIER' as const } };
      const { deleteLoan } = await import('../src/modules/loans/loan.service.js');
      let err: unknown;
      try {
        await deleteLoan(Number(loan503.id), '0000', branchId, cashier);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(approvals.ApprovalRequiredError);
      const reqRow = await approvals.createRequest({
        action: 'loan.delete', entity: 'loan', entityId: loan503.id, branchId, summary: 'Delete 503',
        payload: { loanId: Number(loan503.id), branchId }, matches: (err as InstanceType<typeof approvals.ApprovalRequiredError>).matches, requestedBy: cashierId,
      });
      expect(await approvals.pendingCount()).toBe(1);
      await expect(approvals.decide(reqRow.id, { userId: cashierId, role: 'CASHIER' }, { decision: 'approve' })).rejects.toThrow(/own request/);
      await expect(approvals.decide(reqRow.id, { userId: 999, role: 'BRANCH_MANAGER' }, { decision: 'approve' })).rejects.toThrow(/cannot approve/);
      const done = await approvals.decide(reqRow.id, { userId: ownerId, role: 'SUPER_ADMIN' }, { decision: 'approve' });
      expect(done.status).toBe('approved');
      expect(await prisma.loan.count({ where: { id: loan503.id } })).toBe(0);
      await expect(approvals.decide(reqRow.id, { userId: ownerId, role: 'SUPER_ADMIN' }, { decision: 'approve' })).rejects.toThrow(/Already decided/);

      // the owner deletes directly, no request
      await expect(deleteLoan(Number(loan503.id), undefined, branchId, { actor: { userId: ownerId, role: 'SUPER_ADMIN' } })).rejects.not.toBeInstanceOf(approvals.ApprovalRequiredError);

      const rolled = await imports.rollbackBatch(l.id, ownerId);
      expect(rolled.status).toBe('rolled_back');
      expect(await prisma.loan.count()).toBe(0);
      await imports.rollbackBatch(c.id, ownerId);
      expect(await prisma.customer.count()).toBe(0);
    });
  });
});
