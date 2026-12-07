import jwt, { type SignOptions } from 'jsonwebtoken';
import type { AppUserRole } from './rbac.js';

const SECRET = (() => {
  const s = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production' && (!s || s.length < 32 || s.includes('change'))) {
    throw new Error('JWT_SECRET must be set to a random value of at least 32 characters in production');
  }
  return s ?? 'dev-secret-change-in-production';
})();
const EXPIRES_IN = (process.env.JWT_EXPIRES_IN ?? '8h') as SignOptions['expiresIn'];

export interface JwtPayload {
  sub: number;
  /** Shop (tenant) the user belongs to. Tokens without it are rejected. */
  tenantId: number;
  /** Sign-in mobile number (staff no longer have email logins). */
  mobileNo: string;
  role: AppUserRole;
  branchId: number | null;
  name: string;
  /** Set when Cyberzio support signed in on the owner's behalf (logged with a reason). */
  support?: string;
}

export function signToken(payload: JwtPayload, expiresIn?: SignOptions['expiresIn']): string {
  return jwt.sign(payload, SECRET, { expiresIn: expiresIn ?? EXPIRES_IN });
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, SECRET) as unknown as JwtPayload;
}

// ─── customer portal ─────────────────────────────────────────────────────────
// Signed with a different key, so a portal token can never be used as a staff token.
const PORTAL_KEY = `${SECRET}|portal`;

export interface PortalJwtPayload {
  tenantId: number;
  mobile: string;
  customerIds: number[];
}

export function signPortalToken(payload: PortalJwtPayload): string {
  return jwt.sign(payload, PORTAL_KEY, { expiresIn: '15m', audience: 'portal' });
}

export function verifyPortalToken(token: string): PortalJwtPayload {
  return jwt.verify(token, PORTAL_KEY, { audience: 'portal' }) as unknown as PortalJwtPayload;
}
