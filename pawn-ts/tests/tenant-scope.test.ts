import { describe, expect, it } from 'vitest';
import { buildModelMap, collectForeignKeys, scopeArgs, type ModelMap } from '../src/lib/tenant-scope.js';

const models: ModelMap = buildModelMap([
  {
    name: 'Loan',
    fields: [
      { name: 'id', kind: 'scalar', type: 'BigInt' },
      { name: 'tenantId', kind: 'scalar', type: 'Int' },
      { name: 'branchId', kind: 'scalar', type: 'Int' },
      { name: 'customerId', kind: 'scalar', type: 'BigInt' },
      { name: 'branch', kind: 'object', type: 'Branch', relationFromFields: ['branchId'], relationToFields: ['id'] },
      { name: 'customer', kind: 'object', type: 'Customer', relationFromFields: ['customerId'], relationToFields: ['id'] },
      { name: 'items', kind: 'object', type: 'LoanItem', relationFromFields: [], relationToFields: [] },
    ],
  },
  {
    name: 'LoanItem',
    fields: [
      { name: 'id', kind: 'scalar', type: 'BigInt' },
      { name: 'tenantId', kind: 'scalar', type: 'Int' },
      { name: 'purityId', kind: 'scalar', type: 'Int' },
      { name: 'purity', kind: 'object', type: 'Purity', relationFromFields: ['purityId'], relationToFields: ['id'] },
    ],
  },
  { name: 'Branch', fields: [{ name: 'id', kind: 'scalar', type: 'Int' }, { name: 'tenantId', kind: 'scalar', type: 'Int' }] },
  { name: 'Customer', fields: [{ name: 'id', kind: 'scalar', type: 'BigInt' }, { name: 'tenantId', kind: 'scalar', type: 'Int' }] },
  { name: 'Purity', fields: [{ name: 'id', kind: 'scalar', type: 'Int' }, { name: 'tenantId', kind: 'scalar', type: 'Int' }] },
  { name: 'LoanCondition', fields: [{ name: 'id', kind: 'scalar', type: 'Int' }] },
]);

describe('scopeArgs', () => {
  it('adds tenantId to reads, including calls without args', () => {
    expect(scopeArgs(models, 'Loan', 'findMany', undefined, 7)).toEqual({ where: { tenantId: 7 } });
    expect(scopeArgs(models, 'Loan', 'findUnique', { where: { id: 1n } }, 7)).toEqual({
      where: { id: 1n, tenantId: 7 },
    });
    expect(scopeArgs(models, 'Loan', 'count', { where: { branchId: 1 } }, 7).where).toEqual({
      branchId: 1,
      tenantId: 7,
    });
  });

  it('overrides a tenantId supplied by the caller', () => {
    expect(scopeArgs(models, 'Loan', 'findFirst', { where: { tenantId: 99 } }, 7).where).toEqual({ tenantId: 7 });
  });

  it('stamps tenantId on created rows, including nested creates', () => {
    const out = scopeArgs(
      models,
      'Loan',
      'create',
      { data: { branchId: 1, tenantId: 99, items: { create: [{ purityId: 1 }, { purityId: 2 }] } } },
      7
    );
    const data = out.data as { tenantId: number; items: { create: { tenantId: number }[] } };
    expect(data.tenantId).toBe(7);
    expect(data.items.create.map((i) => i.tenantId)).toEqual([7, 7]);
  });

  it('stamps createMany rows', () => {
    const out = scopeArgs(models, 'LoanItem', 'createMany', { data: [{ purityId: 1 }, { purityId: 2 }] }, 3);
    expect((out.data as { tenantId: number }[]).every((r) => r.tenantId === 3)).toBe(true);
  });

  it('scopes upsert where and create', () => {
    const out = scopeArgs(models, 'Loan', 'upsert', { where: { id: 1n }, create: {}, update: {} }, 4);
    expect(out.where).toEqual({ id: 1n, tenantId: 4 });
    expect(out.create).toEqual({ tenantId: 4 });
  });

  it('never lets an update move a row to another tenant', () => {
    const out = scopeArgs(models, 'Loan', 'update', { where: { id: 1n }, data: { tenantId: 9, branchId: 2 } }, 4);
    expect(out.data).toEqual({ branchId: 2 });
  });

  it('limits nested connect to the tenant', () => {
    const out = scopeArgs(models, 'Loan', 'create', { data: { customer: { connect: { id: 5n } } } }, 4);
    expect((out.data as { customer: { connect: unknown } }).customer.connect).toEqual({ id: 5n, tenantId: 4 });
  });

  it('leaves shared reference tables alone', () => {
    expect(scopeArgs(models, 'LoanCondition', 'findMany', {}, 4)).toEqual({});
  });

  it('refuses unknown operations on tenant tables', () => {
    expect(() => scopeArgs(models, 'Loan', 'findRaw', {}, 4)).toThrow(/does not support/);
  });

  it('does not mutate the caller’s args', () => {
    const args = { where: { id: 1n } };
    scopeArgs(models, 'Loan', 'findUnique', args, 7);
    expect(args).toEqual({ where: { id: 1n } });
  });
});

describe('collectForeignKeys', () => {
  it('finds scalar foreign keys at top level and in nested creates', () => {
    const refs = collectForeignKeys(models, 'Loan', 'create', {
      data: { branchId: 2, customerId: 10n, items: { create: [{ purityId: 3 }, { purityId: 4 }] } },
    });
    expect([...(refs.get('Branch.id')?.values ?? [])]).toEqual([2]);
    expect([...(refs.get('Customer.id')?.values ?? [])]).toEqual([10n]);
    expect([...(refs.get('Purity.id')?.values ?? [])]).toEqual([3, 4]);
  });

  it('ignores reads', () => {
    expect(collectForeignKeys(models, 'Loan', 'findMany', { where: { branchId: 2 } }).size).toBe(0);
  });
});
