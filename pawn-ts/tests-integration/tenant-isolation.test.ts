import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

// Imported after DATABASE_URL is set.
const { basePrisma, prisma } = await import('../src/lib/prisma.js');
const { runWithTenant } = await import('../src/lib/tenant-context.js');

const run = `${Date.now()}`;

describe.skipIf(!url)('tenant isolation (PostgreSQL)', () => {
  let a: { id: number };
  let b: { id: number };
  let aBranch: { id: number };
  let bBranch: { id: number };
  let aCustomer: { id: bigint };
  let bCustomer: { id: bigint };

  const inA = <T>(fn: () => Promise<T>) => runWithTenant(a.id, fn);
  const inB = <T>(fn: () => Promise<T>) => runWithTenant(b.id, fn);

  const customer = (customerId: bigint, name: string) => ({
    customerId,
    name,
    fatherHusbandName: 'F',
    address1: 'Street',
  });

  beforeAll(async () => {
    a = await basePrisma.tenant.create({ data: { name: 'Shop A', slug: `it-a-${run}` } });
    b = await basePrisma.tenant.create({ data: { name: 'Shop B', slug: `it-b-${run}` } });
    aBranch = await inA(() => prisma.branch.create({ data: { code: 'MAIN', name: 'A main' } }));
    bBranch = await inB(() => prisma.branch.create({ data: { code: 'MAIN', name: 'B main' } }));
    // Same customer number in both shops is allowed (per-shop numbering).
    aCustomer = await inA(() => prisma.customer.create({ data: customer(1000n, 'Alice') }));
    bCustomer = await inB(() => prisma.customer.create({ data: customer(1000n, 'Bob') }));
  });

  afterAll(async () => {
    if (!a || !b) return;
    for (const t of [a.id, b.id]) {
      await basePrisma.customer.deleteMany({ where: { tenantId: t } });
      await basePrisma.branch.deleteMany({ where: { tenantId: t } });
    }
    await basePrisma.tenant.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    await basePrisma.$disconnect();
  });

  it('stamps tenant_id on created rows', () => {
    expect(aBranch).toMatchObject({ tenantId: a.id });
    expect(bCustomer).toMatchObject({ tenantId: b.id });
  });

  it('lists only the current shop’s rows', async () => {
    const names = await inA(() => prisma.customer.findMany({ select: { name: true } }));
    expect(names.map((c) => c.name)).toEqual(['Alice']);
    expect(await inB(() => prisma.branch.count())).toBe(1);
  });

  it('cannot read another shop’s row by id', async () => {
    expect(await inA(() => prisma.customer.findUnique({ where: { id: bCustomer.id } }))).toBeNull();
  });

  it('cannot update or delete another shop’s row', async () => {
    await expect(
      inA(() => prisma.customer.update({ where: { id: bCustomer.id }, data: { name: 'Hacked' } }))
    ).rejects.toThrow();
    const res = await inA(() => prisma.customer.deleteMany({ where: { id: bCustomer.id } }));
    expect(res.count).toBe(0);
    const still = await basePrisma.customer.findUnique({ where: { id: bCustomer.id } });
    expect(still?.name).toBe('Bob');
  });

  it('refuses a foreign key that points at another shop', async () => {
    await expect(
      inA(() =>
        prisma.taxDeclaration.create({
          data: { branchId: bBranch.id, commodityTypeId: 1, minAmount: 0n, maxAmount: 1n, taxPercentageGenCus: 1, taxPercentageOtherShop: 1 },
        })
      )
    ).rejects.toMatchObject({ code: 'CROSS_TENANT_REFERENCE' });
  });

  it('refuses queries with no shop selected', async () => {
    await expect(prisma.customer.findMany()).rejects.toMatchObject({ code: 'TENANT_CONTEXT_MISSING' });
  });

  it('keeps the scope inside interactive transactions', async () => {
    const seen = await inA(() => prisma.$transaction((tx) => tx.customer.findMany({ select: { id: true } })));
    expect(seen.map((c) => c.id)).toEqual([aCustomer.id]);
  });

  it('keeps the scope inside batch transactions', async () => {
    const [customers, branches] = await inA(() =>
      prisma.$transaction([prisma.customer.count(), prisma.branch.findMany({ select: { id: true } })])
    );
    expect(customers).toBe(1);
    expect(branches.map((r) => r.id)).toEqual([aBranch.id]);
  });

  it('database rejects an insert that forgets tenant_id', async () => {
    await expect(
      basePrisma.$executeRaw`INSERT INTO branches (code, name) VALUES ('RAW', 'raw')`
    ).rejects.toThrow(/tenant_id/);
  });
});
