import type { NextFunction, Request, Response } from 'express';

/**
 * Basic security headers for every API response. nginx may add the same ones; repeating them here
 * keeps them when the API is reached another way. HSTS only in production (HTTPS is assumed there).
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // No includeSubDomains: other hosts on the same domain may not all be HTTPS.
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
}
