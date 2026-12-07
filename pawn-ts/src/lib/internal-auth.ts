import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../shared/errors.js';

/**
 * Calls between the ERP and the control plane (admin app) are signed with a shared secret
 * (CONTROL_PLANE_SECRET, same value on both sides):
 *   X-Signature: t=<unix seconds>,s=<hex HMAC-SHA256 of "<t>.<METHOD> <path>.<raw body>">
 * Requests older than 5 minutes are refused.
 */
export const SIGNATURE_HEADER = 'x-signature';
const MAX_SKEW_S = 300;

export function signRequest(secret: string, method: string, path: string, body: string, now = Date.now()): string {
  const t = Math.floor(now / 1000);
  const s = createHmac('sha256', secret).update(`${t}.${method.toUpperCase()} ${path}.${body}`).digest('hex');
  return `t=${t},s=${s}`;
}

export function verifySignature(
  secret: string,
  header: string | undefined,
  method: string,
  path: string,
  body: string,
  now = Date.now()
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=', 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > MAX_SKEW_S || !parts.s) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${method.toUpperCase()} ${path}.${body}`).digest();
  const given = Buffer.from(parts.s, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function controlPlaneSecret(): string | null {
  const s = process.env.CONTROL_PLANE_SECRET?.trim();
  return s && s.length >= 32 ? s : null;
}

/** Express guard for /internal routes. */
export function requireInternalSignature(req: Request, _res: Response, next: NextFunction) {
  const secret = controlPlaneSecret();
  if (!secret) return next(new AppError(503, 'NOT_CONFIGURED', 'CONTROL_PLANE_SECRET is not set'));
  const raw = (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ?? '';
  const ok = verifySignature(secret, req.header(SIGNATURE_HEADER), req.method, req.originalUrl, raw);
  if (!ok) return next(new AppError(401, 'BAD_SIGNATURE', 'Request signature does not match'));
  next();
}
