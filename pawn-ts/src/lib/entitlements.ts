import type { NextFunction, Request, Response } from 'express';
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { AppError } from '../shared/errors.js';
import { isOnPrem } from './deployment.js';
import { canonicalPayload, getLicenceStatus, type LicencePayload } from './licence.js';
import { basePrisma } from './prisma.js';
import { invalidateTenantStatus } from './tenant-cache.js';

/**
 * What a shop's plan allows. SaaS shops get it from the control plane (signed by Cyberzio,
 * pushed on every change and pulled every 15 minutes); on-premise shops from the licence.
 * A shop with nothing stored (development, or before the first sync) may use everything.
 */
export const FEATURES = [
  'repledge',
  'auctions',
  'investments',
  'gl',
  'whatsapp',
  'upi',
  'portal',
  'approvals',
  'vault',
  'registers',
  'gst',
  'api',
] as const;
export type Feature = (typeof FEATURES)[number];

export type TenantPlanStatus = 'active' | 'read_only' | 'suspended' | 'cancelled';

export interface EntitlementPayload {
  tenantSlug: string;
  plan: string;
  status: TenantPlanStatus;
  /** null = no limit */
  maxBranches: number | null;
  maxStaff: number | null;
  features: string[];
  issuedAt: string;
  /** After this the copy is stale; the shop keeps working with it (no lock-out when the control plane is down). */
  expiresAt: string;
}

export interface SignedEntitlements {
  payload: EntitlementPayload;
  signature: string;
}

export interface Entitlements {
  plan: string;
  status: TenantPlanStatus;
  maxBranches: number | null;
  maxStaff: number | null;
  features: Feature[];
  source: 'control_plane' | 'licence' | 'none';
  stale?: boolean;
}

const ALL: Entitlements = {
  plan: 'unrestricted',
  status: 'active',
  maxBranches: null,
  maxStaff: null,
  features: [...FEATURES],
  source: 'none',
};

let publicKeyCache: KeyObject | null | undefined;
function controlPlaneKey(): KeyObject | null {
  if (publicKeyCache !== undefined) return publicKeyCache;
  const pem = process.env.CONTROL_PLANE_PUBLIC_KEY?.replace(/\\n/g, '\n');
  publicKeyCache = pem ? createPublicKey(pem) : null;
  return publicKeyCache;
}

/** For tests. */
export function setControlPlaneKey(key: KeyObject | null | undefined) {
  publicKeyCache = key;
}

export function verifyEntitlements(file: SignedEntitlements, key = controlPlaneKey()): boolean {
  if (!key) return false;
  try {
    return verify(
      null,
      canonicalPayload(file.payload as unknown as LicencePayload),
      key,
      Buffer.from(file.signature, 'base64')
    );
  } catch {
    return false;
  }
}

function fromPayload(p: EntitlementPayload, now = new Date()): Entitlements {
  const features = p.features.filter((f): f is Feature => (FEATURES as readonly string[]).includes(f));
  return {
    plan: p.plan,
    status: p.status,
    maxBranches: p.maxBranches,
    maxStaff: p.maxStaff,
    features,
    source: 'control_plane',
    stale: Date.parse(p.expiresAt) < now.getTime(),
  };
}

function fromLicence(): Entitlements {
  const st = getLicenceStatus();
  if (!st || (st.state !== 'valid' && st.state !== 'expired')) return ALL;
  const p = st.payload;
  return {
    plan: 'licence',
    // An expired licence (after any grace) leaves the shop read-only, like an unpaid subscription.
    status: st.state === 'expired' && st.daysOver > Number(process.env.LICENCE_GRACE_DAYS ?? 15) ? 'read_only' : 'active',
    maxBranches: p.maxBranches,
    maxStaff: null,
    features: p.features?.length
      ? p.features.filter((f): f is Feature => (FEATURES as readonly string[]).includes(f))
      : [...FEATURES],
    source: 'licence',
  };
}

// ─── cache ─────────────────────────────────────────────────────────────────

const cache = new Map<number, { value: Entitlements; at: number }>();
const TTL = 60_000;

export async function getEntitlements(tenantId: number): Promise<Entitlements> {
  if (isOnPrem()) return fromLicence();
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const row = await basePrisma.tenant.findUnique({ where: { id: tenantId }, select: { entitlements: true } });
  const stored = row?.entitlements as SignedEntitlements | null | undefined;
  const value = stored?.payload ? fromPayload(stored.payload) : ALL;
  cache.set(tenantId, { value, at: Date.now() });
  return value;
}

export function invalidateEntitlements(tenantId: number) {
  cache.delete(tenantId);
}

/**
 * Store a signed copy from the control plane and apply its status to the shop.
 * Refused unless signed by Cyberzio's key and made for this shop.
 */
export async function applyEntitlements(slug: string, file: SignedEntitlements) {
  if (!file?.payload || !file.signature) throw new AppError(422, 'VALIDATION_ERROR', 'Missing entitlements');
  if (!verifyEntitlements(file)) throw new AppError(401, 'BAD_SIGNATURE', 'Entitlements signature does not match');
  if (file.payload.tenantSlug !== slug) throw new AppError(422, 'VALIDATION_ERROR', 'Entitlements are for another shop');
  const tenant = await basePrisma.tenant.findUnique({ where: { slug } });
  if (!tenant) throw new AppError(404, 'NOT_FOUND', 'Shop not found');

  const previous = tenant.entitlements as SignedEntitlements | null;
  if (previous?.payload?.issuedAt && Date.parse(previous.payload.issuedAt) > Date.parse(file.payload.issuedAt)) {
    return { applied: false, reason: 'older than the stored copy' };
  }
  const status = tenant.status === 'provisioning' ? 'provisioning' : file.payload.status;
  await basePrisma.tenant.update({
    where: { id: tenant.id },
    data: {
      entitlements: file as unknown as object,
      entitlementsFetchedAt: new Date(),
      status,
    },
  });
  invalidateEntitlements(tenant.id);
  invalidateTenantStatus(tenant.id);
  return { applied: true, status };
}

// ─── route guards ──────────────────────────────────────────────────────────

export function hasFeature(e: Entitlements, f: Feature) {
  return e.features.includes(f);
}

/** 403 when the shop's plan does not include the feature. */
export function requireFeature(feature: Feature) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const tenantId = req.tenant?.id ?? req.user?.tenantId;
    if (!tenantId) return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    getEntitlements(tenantId)
      .then((e) => {
        if (!hasFeature(e, feature)) {
          throw new AppError(403, 'NOT_IN_PLAN', 'Your plan does not include this feature. Upgrade in Subscription & billing.');
        }
        next();
      })
      .catch(next);
  };
}

/** Read-only shops (payment overdue) can view and take payments, but not lend more. */
export function blockWhenReadOnly(req: Request, _res: Response, next: NextFunction) {
  if (req.tenant?.readOnly) {
    return next(
      new AppError(403, 'READ_ONLY', 'Your subscription payment is overdue. New loans are paused until it is paid.')
    );
  }
  next();
}

export async function assertWithinLimit(tenantId: number, kind: 'branches' | 'staff', current: number) {
  const e = await getEntitlements(tenantId);
  const max = kind === 'branches' ? e.maxBranches : e.maxStaff;
  if (max != null && current >= max) {
    throw new AppError(
      403,
      'PLAN_LIMIT',
      kind === 'branches'
        ? `Your plan allows ${max} branch(es). Add a branch in Subscription & billing.`
        : `Your plan allows ${max} staff login(s). Upgrade in Subscription & billing.`
    );
  }
}
