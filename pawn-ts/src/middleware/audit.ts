import type { NextFunction, Request, Response } from 'express';
import { logAudit } from '../lib/audit.service.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function entityFromPath(path: string): string {
  const segment = path.replace(/^\/api\/v1\/?/, '').split('/')[0];
  return segment || 'unknown';
}

export function auditMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!MUTATING_METHODS.has(req.method)) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);
  res.json = (body: unknown) => {
    if (res.statusCode < 400 && req.user) {
      const entity = entityFromPath(req.originalUrl ?? req.path);
      void logAudit(req.user.sub, req.method, entity, undefined, {
        path: req.originalUrl ?? req.path,
        method: req.method,
        body: sanitizeBody(req.body),
      }).catch(() => {});
    }
    return originalJson(body);
  };

  next();
}

/**
 * Field names never written to the audit log: PINs (security PIN, MPIN), passwords, OTPs,
 * tokens and secrets (e.g. the WhatsApp access token), and Aadhaar numbers (encrypted at rest).
 */
const SECRET_KEY = /(pin|password|passwordhash|otp|token|secret|apikey|aadhaar\w*)$/i;

export function sanitizeBody(body: unknown, depth = 0): unknown {
  if (!body || typeof body !== 'object' || depth > 5) return body;
  if (Array.isArray(body)) return body.map((v) => sanitizeBody(v, depth + 1));
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    copy[k] = SECRET_KEY.test(k) && v != null && v !== '' ? '[redacted]' : sanitizeBody(v, depth + 1);
  }
  return copy;
}
