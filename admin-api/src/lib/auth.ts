import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AppError } from './errors.js';
import { prisma } from './prisma.js';

export type AdminRole = 'owner' | 'sales' | 'support' | 'finance';
export type AdminPermission =
  | 'crm'
  | 'clients.read'
  | 'clients.write'
  | 'clients.login_as'
  | 'billing'
  | 'gateways'
  | 'plans'
  | 'migrations'
  | 'team';

const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  owner: ['crm', 'clients.read', 'clients.write', 'clients.login_as', 'billing', 'gateways', 'plans', 'migrations', 'team'],
  sales: ['crm', 'clients.read'],
  support: ['clients.read', 'clients.login_as', 'migrations'],
  finance: ['clients.read', 'billing', 'gateways'],
};

export function permissionsFor(role: string): AdminPermission[] {
  return ROLE_PERMISSIONS[role as AdminRole] ?? [];
}

const SECRET = (() => {
  const s = process.env.ADMIN_JWT_SECRET;
  if (process.env.NODE_ENV === 'production' && (!s || s.length < 32 || s.includes('change'))) {
    throw new Error('ADMIN_JWT_SECRET must be a random value of at least 32 characters in production');
  }
  return s ?? 'admin-dev-secret-change-in-production';
})();

export interface AdminJwt {
  sub: number;
  role: AdminRole;
  name: string;
  /** "pending_totp" tokens can only finish 2-step sign-in */
  stage?: 'pending_totp';
}

export function signAdminToken(p: AdminJwt, expiresIn: jwt.SignOptions['expiresIn'] = '8h') {
  return jwt.sign(p, SECRET, { expiresIn, audience: 'admin' });
}

export function verifyAdminToken(t: string): AdminJwt {
  return jwt.verify(t, SECRET, { audience: 'admin' }) as unknown as AdminJwt;
}

/** Short-lived signed links (receipt PDFs for shop owners). */
export function signLinkToken(data: object, minutes = 10) {
  return jwt.sign(data, SECRET, { expiresIn: `${minutes}m`, audience: 'link' });
}
export function verifyLinkToken<T>(t: string): T {
  return jwt.verify(t, SECRET, { audience: 'link' }) as T;
}

declare global {
  namespace Express {
    interface Request {
      admin?: AdminJwt;
    }
  }
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return next(new AppError(401, 'UNAUTHORIZED', 'Sign in'));
  let p: AdminJwt;
  try {
    p = verifyAdminToken(h.slice(7));
  } catch {
    return next(new AppError(401, 'INVALID_TOKEN', 'Session ended; sign in again'));
  }
  if (p.stage === 'pending_totp') return next(new AppError(401, 'TOTP_REQUIRED', 'Enter the 6-digit code'));
  prisma.adminUser
    .findUnique({ where: { id: p.sub } })
    .then(async (u) => {
      if (!u || !u.isActive) throw new AppError(401, 'INVALID_TOKEN', 'Account disabled');
      req.admin = { ...p, role: u.role as AdminRole, name: u.name };
      if (!u.lastActiveAt || Date.now() - u.lastActiveAt.getTime() > 60_000) {
        await prisma.adminUser.update({ where: { id: u.id }, data: { lastActiveAt: new Date() } });
      }
      next();
    })
    .catch(next);
}

export function can(permission: AdminPermission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.admin || !permissionsFor(req.admin.role).includes(permission)) {
      return next(new AppError(403, 'FORBIDDEN', 'Your role cannot do this'));
    }
    next();
  };
}
