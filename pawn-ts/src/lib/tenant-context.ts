import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from '../shared/errors.js';

/**
 * Which shop (tenant) the current request or job is acting for.
 *
 * - The auth middleware runs each request inside `runWithTenant(user.tenantId, …)`.
 * - Scripts, seeds and platform jobs that must see every tenant use `runAsSystem(…)`.
 * - With neither, tenant-scoped database queries fail (see src/lib/prisma.ts).
 */
export interface TenantContext {
  tenantId: number | null;
  /** True only for platform code that is allowed to read or write across tenants. */
  system: boolean;
}

const storage = new AsyncLocalStorage<TenantContext>();

export function runWithTenant<T>(tenantId: number, fn: () => T): T {
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    throw new AppError(401, 'TENANT_REQUIRED', 'A valid shop account is required');
  }
  return storage.run({ tenantId, system: false }, () => settleInside(fn));
}

export function runAsSystem<T>(fn: () => T): T {
  return storage.run({ tenantId: null, system: true }, () => settleInside(fn));
}

/**
 * Prisma queries are lazy: they run when awaited, not when called. If `fn` returns a
 * query (or any thenable), start it here so it runs inside the scope even when the
 * caller awaits it after the scope has ended.
 */
function settleInside<T>(fn: () => T): T {
  const result = fn();
  if (result && typeof (result as { then?: unknown }).then === 'function') {
    return Promise.resolve(result) as T;
  }
  return result;
}

export function getTenantContext(): TenantContext | undefined {
  return storage.getStore();
}

export function currentTenantId(): number | null {
  return storage.getStore()?.tenantId ?? null;
}

export function requireTenantId(): number {
  const id = currentTenantId();
  if (id == null) {
    throw new AppError(500, 'TENANT_CONTEXT_MISSING', 'No shop selected for this operation');
  }
  return id;
}

/**
 * Express middleware helper: continue the request chain inside the tenant scope.
 * Express 5 awaits async handlers, so the scope covers the whole request.
 */
export function enterTenant(tenantId: number, next: () => void) {
  runWithTenant(tenantId, next);
}
