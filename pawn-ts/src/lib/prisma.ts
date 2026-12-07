import { Prisma, PrismaClient } from '@prisma/client';
import { FOREIGN_KEYS } from './tenant-fks.generated.js';
import { getTenantContext } from './tenant-context.js';
import { buildModelMap, collectForeignKeys, scopeArgs } from './tenant-scope.js';
import { AppError } from '../shared/errors.js';

/**
 * Unscoped client. Only for platform code (migrations, tenant provisioning, health checks).
 * Business code must import `prisma` below.
 */
export const basePrisma = new PrismaClient();

const MODELS = buildModelMap(Prisma.dmmf.datamodel.models, FOREIGN_KEYS);

/**
 * Tenant-scoped client: every query on a model with tenantId is limited to the current
 * shop, and every created row (including nested creates) is stamped with it.
 * Without a tenant context the query is refused — it never falls back to "all shops".
 */
export const prisma = basePrisma.$extends({
  name: 'tenant-scope',
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (!MODELS[model]?.scoped) return query(args);
        const ctx = getTenantContext();
        if (ctx?.system) return query(args);
        if (ctx?.tenantId == null) {
          throw new AppError(500, 'TENANT_CONTEXT_MISSING', `No shop selected for ${model}.${operation}`);
        }
        const scoped = scopeArgs(MODELS, model, operation, args, ctx.tenantId);
        await assertForeignKeysInTenant(model, operation, scoped, ctx.tenantId);
        return query(scoped as typeof args);
      },
    },
  },
});

/**
 * Refuse writes whose foreign keys point at another shop's rows (e.g. a branchId or
 * customerId taken from a request body). Rows created earlier in the same, still-open
 * transaction are not visible here; they belong to this shop anyway, and a missing row
 * is still caught by the database's own foreign-key check.
 */
async function assertForeignKeysInTenant(model: string, operation: string, args: unknown, tenantId: number) {
  const refs = collectForeignKeys(MODELS, model, operation, args);
  for (const [key, { references, values }] of refs) {
    const related = key.slice(0, key.indexOf('.'));
    const delegate = (basePrisma as unknown as Record<string, { count: (a: unknown) => Promise<number> }>)[
      related.charAt(0).toLowerCase() + related.slice(1)
    ];
    const foreign = await delegate.count({
      where: { [references]: { in: [...values] }, tenantId: { not: tenantId } },
    });
    if (foreign > 0) {
      throw new AppError(403, 'CROSS_TENANT_REFERENCE', `${model} refers to a ${related} that is not in this shop`);
    }
  }
}

export type TenantPrismaClient = typeof prisma;
export type TenantTransactionClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
