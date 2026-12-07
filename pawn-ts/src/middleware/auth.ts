import type { NextFunction, Request, Response } from 'express';
import { ensureCommodityIdCache } from '../lib/interest.js';
import { verifyToken, type JwtPayload } from '../lib/jwt.js';
import { hasPermission, type Permission } from '../lib/rbac.js';
import { getTenantBranchIds, getTenantStatus } from '../lib/tenant-cache.js';
import { runWithTenant } from '../lib/tenant-context.js';
import { AppError } from '../shared/errors.js';

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
      /** Shop the request acts for, set by `authenticate`. */
      tenant?: { id: number; branchIds: number[]; readOnly?: boolean };
    }
  }
}

/**
 * Verifies the bearer token, checks the shop is active, then runs the rest of the
 * request inside that shop's tenant scope (all database access is limited to it).
 */
export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
  }
  let user: JwtPayload;
  try {
    user = verifyToken(header.slice(7));
  } catch {
    return next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired token'));
  }
  if (!Number.isInteger(user.tenantId) || user.tenantId <= 0) {
    // Tokens issued before multi-tenancy have no tenantId: ask the user to sign in again.
    return next(new AppError(401, 'INVALID_TOKEN', 'Please sign in again'));
  }
  req.user = user;

  runWithTenant(user.tenantId, () => {
    void (async () => {
      const status = await getTenantStatus(user.tenantId);
      if (status !== 'active' && status !== 'read_only') {
        throw new AppError(403, 'TENANT_INACTIVE', 'This shop account is not active. Contact support.');
      }
      req.tenant = {
        id: user.tenantId,
        branchIds: await getTenantBranchIds(user.tenantId),
        readOnly: status === 'read_only',
      };
      if (user.branchId != null && !req.tenant.branchIds.includes(user.branchId)) {
        throw new AppError(401, 'INVALID_TOKEN', 'Please sign in again');
      }
      await ensureCommodityIdCache();
    })().then(() => next(), next);
  });
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    }
    if (!hasPermission(req.user.role, permission)) {
      return next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
    }
    next();
  };
}

/**
 * Branch the request works on. Super admins may pick any branch of their own shop;
 * other users are fixed to their branch. A branch from another shop is refused.
 */
export function resolveBranchId(req: Request, queryBranchId?: number): number {
  const allowed = req.tenant?.branchIds ?? [];
  let branchId: number | undefined;
  if (req.user?.role === 'SUPER_ADMIN' && queryBranchId) branchId = queryBranchId;
  else if (req.user?.branchId) branchId = req.user.branchId;
  else branchId = queryBranchId ?? allowed[0];

  if (branchId == null) {
    throw new AppError(400, 'BRANCH_REQUIRED', 'Create a branch first');
  }
  if (!allowed.includes(branchId)) {
    throw new AppError(403, 'BRANCH_FORBIDDEN', 'Branch not found in this shop');
  }
  return branchId;
}

/** For services that accept a branch id from the request body (e.g. transfers, user branch). */
export function assertBranchInTenant(req: Request, branchId: number | null | undefined) {
  if (branchId == null) return;
  if (!req.tenant?.branchIds.includes(branchId)) {
    throw new AppError(403, 'BRANCH_FORBIDDEN', 'Branch not found in this shop');
  }
}
