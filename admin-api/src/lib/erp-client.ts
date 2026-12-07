import { AppError } from './errors.js';
import { env } from './env.js';
import { SIGNATURE_HEADER, signRequest } from './internal-auth.js';

/** Control plane → shop ERP internal API (signed with CONTROL_PLANE_SECRET). */
function secret(): string {
  const s = process.env.CONTROL_PLANE_SECRET?.trim();
  if (!s || s.length < 32) throw new AppError(503, 'NOT_CONFIGURED', 'CONTROL_PLANE_SECRET is not set (32+ characters)');
  return s;
}

async function call<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
  const url = new URL(`${env.erpApiUrl}/internal${path}`);
  const raw = body === undefined ? '' : JSON.stringify(body);
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signRequest(secret(), method, url.pathname + url.search, raw) },
    body: method === 'GET' ? undefined : raw,
    signal: AbortSignal.timeout(60_000),
  }).catch((e: Error) => {
    throw new AppError(502, 'ERP_DOWN', `Shop system not reachable: ${e.message}`);
  });
  const json = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: { code: string; message: string } } | null;
  if (!res.ok || !json?.success) {
    throw new AppError(res.status >= 500 ? 502 : res.status, json?.error?.code ?? 'ERP_ERROR', json?.error?.message ?? `Shop system error ${res.status}`);
  }
  return json.data as T;
}

export interface SignedEntitlements {
  payload: unknown;
  signature: string;
}

export const erp = {
  /** A mobile number only has to be unique within a shop, and a new shop has no staff yet: slug only. */
  availability: (slug: string) => call<{ slugFree: boolean }>('POST', '/availability', { slug }),
  provision: (input: {
    shopName: string;
    slug: string;
    ownerName: string;
    /** Normalised 10-digit mobile */
    ownerMobile: string;
    /** bcrypt (cost 10) of the owner's 6-digit MPIN; the plain MPIN is never sent */
    ownerMpinHash: string;
    branchName?: string;
    language?: string;
    entitlements?: SignedEntitlements;
  }) => call<{ tenantId: number; slug: string }>('POST', '/tenants', input),
  pushEntitlements: (slug: string, file: SignedEntitlements) => call<{ applied: boolean }>('PUT', `/tenants/${slug}/entitlements`, file),
  usage: (slug: string) =>
    call<{ status: string; branches: number; staff: number; openLoans: number; customers: number; whatsappThisMonth: number; upiThisMonth: number }>(
      'GET',
      `/tenants/${slug}/usage`
    ),
  loginLink: (slug: string, purpose: 'owner_first_login' | 'support', actor?: string, reason?: string) =>
    call<{ code: string }>('POST', `/tenants/${slug}/login-link`, { purpose, actor, reason }),
};

/** Browser address that signs the owner in with a one-time code (kept in the #fragment, never logged). */
export function handoffUrl(slug: string, code: string) {
  const base = env.erpAppUrl(slug);
  const sep = base.includes('/login') ? '' : '/login';
  return `${base}${sep}#handoff=${encodeURIComponent(code)}`;
}
