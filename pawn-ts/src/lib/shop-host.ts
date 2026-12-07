/**
 * Shop web addresses.
 *
 * ERP_APP_URL is where staff and customers open the app. Two forms:
 *   https://app.example.in            one address for every shop (portal at /p/<slug>)
 *   https://{slug}.example.in         each shop on its own sub-domain (portal at /p)
 *
 * With the sub-domain form the API also reads the shop from the request's host, so a shop's
 * login page only accepts that shop's staff.
 */
import type { NextFunction, Request, Response } from 'express';
import { basePrisma } from './prisma.js';

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

function template(): string {
  return (process.env.ERP_APP_URL ?? 'http://localhost:5174').trim().replace(/\/+$/, '');
}

/** True when each shop has its own sub-domain. */
export function usesSubdomains(): boolean {
  return template().includes('{slug}');
}

/** Base web address of a shop's app. */
export function shopAppUrl(slug: string): string {
  const t = template();
  return t.includes('{slug}') ? t.replace('{slug}', slug) : t;
}

/** Customer portal address for a shop. */
export function portalUrl(slug: string): string {
  return usesSubdomains() ? `${shopAppUrl(slug)}/p` : `${shopAppUrl(slug)}/p/${slug}`;
}

/**
 * The shop slug in a host name, e.g. "lakshmi" in "lakshmi.example.in:443", or null when the
 * host is not a shop sub-domain (or sub-domains are not used).
 */
export function slugFromHost(host: string | undefined | null): string | null {
  if (!host || !usesSubdomains()) return null;
  let pattern: URL;
  try {
    pattern = new URL(template().replace('{slug}', 'slug-placeholder'));
  } catch {
    return null;
  }
  const suffix = pattern.hostname.replace(/^slug-placeholder/, ''); // ".example.in"
  const hostname = host.split(',')[0]!.trim().toLowerCase().replace(/:\d+$/, '');
  if (!suffix || !hostname.endsWith(suffix)) return null;
  const slug = hostname.slice(0, -suffix.length);
  return SLUG_RE.test(slug) && !RESERVED.has(slug) ? slug : null;
}

/** Sub-domains that are never shops. */
const RESERVED = new Set(['www', 'app', 'api', 'admin', 'portal', 'mail', 'static', 'cdn']);

const cache = new Map<string, { id: number | null; at: number }>();

/** Tenant id for a slug (cached for a minute). */
export async function tenantIdForSlug(slug: string): Promise<number | null> {
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.at < 60_000) return hit.id;
  const t = await basePrisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  cache.set(slug, { id: t?.id ?? null, at: Date.now() });
  return t?.id ?? null;
}

declare global {
  namespace Express {
    interface Request {
      /** Shop slug from the host name (sub-domain mode only). */
      hostShop?: string | null;
    }
  }
}

/**
 * Reads the shop from the host. Behind a proxy, X-Forwarded-Host is used only when
 * TRUST_PROXY is set (otherwise anyone could send the header).
 */
export function hostShopMiddleware(req: Request, _res: Response, next: NextFunction) {
  const forwarded = process.env.TRUST_PROXY ? req.headers['x-forwarded-host'] : undefined;
  const host = (Array.isArray(forwarded) ? forwarded[0] : forwarded) || req.headers.host;
  req.hostShop = slugFromHost(host);
  next();
}

/** CORS check that also allows every shop sub-domain of ERP_APP_URL. */
export function corsOrigin(origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) {
  if (!origin) return cb(null, true);
  const configured = (process.env.CORS_ORIGIN ?? 'http://localhost:5174').split(',').map((s) => s.trim().replace(/\/+$/, ''));
  if (configured.includes(origin)) return cb(null, true);
  if (usesSubdomains()) {
    try {
      const u = new URL(origin);
      const base = new URL(template().replace('{slug}', 'x'));
      if (u.protocol === base.protocol && slugFromHost(u.host)) return cb(null, true);
    } catch {
      /* not a URL */
    }
  }
  cb(null, false);
}
