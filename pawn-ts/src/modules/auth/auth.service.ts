import { tenantIdForSlug } from '../../lib/shop-host.js';
import { randomBytes } from 'node:crypto';
import type { AppUserRole } from '../../lib/rbac.js';
import { basePrisma, prisma } from '../../lib/prisma.js';
import { getTenantStatus } from '../../lib/tenant-cache.js';
import { requireTenantId, runWithTenant } from '../../lib/tenant-context.js';
import { assertWithinLimit } from '../../lib/entitlements.js';
import { signToken } from '../../lib/jwt.js';
import { checkMpin, hashMpin, LOCK_MINUTES, MAX_FAILED_LOGINS, normalizeMobile } from '../../lib/login-credentials.js';
import { logAudit } from '../../lib/audit.service.js';
import { getRolePermissionsMatrix, ALL_PERMISSIONS } from '../../lib/rbac.js';
import { AppError } from '../../shared/errors.js';
import { getSessionTimeoutMinutes, supportedLanguages } from '../settings/organization.service.js';
import type { createUserSchema, updateUserSchema } from './auth.schema.js';
import type { z } from 'zod';

/** Same answer for an unknown mobile, a wrong MPIN or another shop's staff (no hints). */
const badLogin = () => new AppError(401, 'INVALID_CREDENTIALS', 'Wrong mobile number or MPIN');
const locked = (until: Date) =>
  new AppError(423, 'LOGIN_LOCKED', 'Too many wrong tries. Try again later.', { lockedUntil: until.toISOString() });

/**
 * Staff sign-in with mobile number + 6-digit MPIN. The shop comes from the sub-domain, or on the
 * shared address from the shop code typed on the login page. 5 wrong MPINs lock the login for 15 minutes.
 */
export async function login(input: { mobile: string; mpin: string; shop?: string }, hostShop?: string | null) {
  const slug = hostShop || input.shop || null;
  if (!slug) throw new AppError(422, 'SHOP_REQUIRED', 'Enter your shop code');
  const tenantId = await tenantIdForSlug(slug);
  const mobileNo = normalizeMobile(input.mobile);
  if (!tenantId || !mobileNo) throw badLogin();

  // Mobile numbers are unique per shop, so the lookup needs the shop first.
  const user = await basePrisma.user.findUnique({ where: { tenantId_mobileNo: { tenantId, mobileNo } } });
  if (!user || !user.isActive || !user.mpinHash) throw badLogin();
  if (user.lockedUntil && user.lockedUntil > new Date()) throw locked(user.lockedUntil);

  if (!(await checkMpin(input.mpin, user.mpinHash))) {
    const failed = user.failedLogins + 1;
    if (failed >= MAX_FAILED_LOGINS) {
      const until = new Date(Date.now() + LOCK_MINUTES * 60_000);
      await basePrisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: until } });
      await runWithTenant(user.tenantId, () => logAudit(user.id, 'LOGIN_LOCKED', 'auth', String(user.id)));
      throw locked(until);
    }
    await basePrisma.user.update({ where: { id: user.id }, data: { failedLogins: failed } });
    throw badLogin();
  }

  if (user.failedLogins > 0 || user.lockedUntil) {
    await basePrisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
  }
  return issueSession(user);
}

type SessionUser = {
  id: number;
  tenantId: number;
  mobileNo: string | null;
  role: AppUserRole;
  branchId: number | null;
  name: string;
  preferredLanguage: string;
};

async function issueSession(user: SessionUser, support?: { actor: string; reason: string }) {
  const status = await getTenantStatus(user.tenantId);
  if (status !== 'active' && status !== 'read_only') {
    throw new AppError(403, 'TENANT_INACTIVE', 'This shop account is not active. Contact support.');
  }

  return runWithTenant(user.tenantId, async () => {
    const sessionMinutes = await getSessionTimeoutMinutes();
    const token = signToken(
      {
        sub: user.id,
        tenantId: user.tenantId,
        mobileNo: user.mobileNo ?? '',
        role: user.role,
        branchId: user.branchId,
        name: user.name,
        ...(support ? { support: support.actor } : {}),
      },
      support ? '60m' : `${sessionMinutes}m`
    );

    await logAudit(
      user.id,
      support ? 'SUPPORT_LOGIN' : 'LOGIN',
      'auth',
      String(user.id),
      support ? { by: support.actor, reason: support.reason } : undefined
    );

    return {
      token,
      sessionTimeoutMinutes: sessionMinutes,
      user: {
        id: user.id,
        mobileNo: user.mobileNo,
        name: user.name,
        role: user.role,
        branchId: user.branchId,
        preferredLanguage: user.preferredLanguage,
      },
      readOnly: status === 'read_only',
      support: support?.actor ?? null,
    };
  });
}

/** Control plane: a 2-minute, single-use sign-in link for the shop owner. */
export async function createHandoff(input: {
  tenantId: number;
  purpose: 'owner_first_login' | 'support';
  actor?: string;
  reason?: string;
}) {
  if (input.purpose === 'support' && !input.reason?.trim()) {
    throw new AppError(422, 'VALIDATION_ERROR', 'A reason is required for support access');
  }
  const owner = await basePrisma.user.findFirst({
    where: { tenantId: input.tenantId, role: 'SUPER_ADMIN', isActive: true },
    orderBy: { id: 'asc' },
  });
  if (!owner) throw new AppError(404, 'NOT_FOUND', 'The shop has no active owner login');
  const id = randomBytes(24).toString('base64url');
  await basePrisma.loginHandoff.create({
    data: {
      id,
      tenantId: input.tenantId,
      userId: owner.id,
      purpose: input.purpose,
      actor: input.actor?.slice(0, 120) ?? null,
      reason: input.reason?.slice(0, 300) ?? null,
      expiresAt: new Date(Date.now() + 2 * 60_000),
    },
  });
  return { code: id };
}

/** Browser side of a handoff link: swap the one-time code for a normal session. */
export async function redeemHandoff(code: string, hostShop?: string | null) {
  const claimed = await basePrisma.loginHandoff.updateMany({
    where: { id: code, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (claimed.count === 0) throw new AppError(401, 'INVALID_LINK', 'This sign-in link has expired. Please sign in.');
  const h = await basePrisma.loginHandoff.findUniqueOrThrow({ where: { id: code } });
  const user = await basePrisma.user.findUnique({ where: { id: h.userId } });
  if (!user || !user.isActive || user.tenantId !== h.tenantId) {
    throw new AppError(401, 'INVALID_LINK', 'This sign-in link is no longer valid');
  }
  if (hostShop && (await tenantIdForSlug(hostShop)) !== user.tenantId) {
    throw new AppError(401, 'INVALID_LINK', 'This sign-in link is for another shop');
  }
  return issueSession(user, h.purpose === 'support' ? { actor: h.actor ?? 'Cyberzio support', reason: h.reason ?? '' } : undefined);
}

export async function getMe(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { branch: { select: { id: true, code: true, name: true } } },
  });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  const sessionTimeoutMinutes = await getSessionTimeoutMinutes();
  return {
    id: user.id,
    mobileNo: user.mobileNo,
    name: user.name,
    role: user.role,
    branchId: user.branchId,
    branch: user.branch,
    preferredLanguage: user.preferredLanguage,
    isActive: user.isActive,
    sessionTimeoutMinutes,
  };
}

type UserRow = {
  id: number;
  mobileNo: string | null;
  name: string;
  role: string;
  branchId: number | null;
  isActive: boolean;
  lockedUntil: Date | null;
  mpinHash: string | null;
};

const publicUser = (u: UserRow) => ({
  id: u.id,
  mobileNo: u.mobileNo,
  name: u.name,
  role: u.role,
  branchId: u.branchId,
  isActive: u.isActive,
  /** False for logins made before MPINs: the owner must set one before they can sign in. */
  hasMpin: !!u.mpinHash,
  lockedUntil: u.lockedUntil && u.lockedUntil > new Date() ? u.lockedUntil.toISOString() : null,
});

async function assertMobileFree(mobileNo: string, exceptUserId?: number) {
  const taken = await prisma.user.findFirst({
    where: { mobileNo, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) },
    select: { id: true },
  });
  if (taken) throw new AppError(409, 'DUPLICATE_MOBILE', 'This mobile number already has a login in this shop');
}

export async function createUser(input: z.infer<typeof createUserSchema>, actorId: number) {
  await assertMobileFree(input.mobileNo);
  await assertWithinLimit(requireTenantId(), 'staff', await prisma.user.count({ where: { isActive: true } }));

  const user = await prisma.user.create({
    data: {
      mobileNo: input.mobileNo,
      mpinHash: await hashMpin(input.mpin),
      name: input.name,
      role: input.role,
      branchId: input.branchId ?? null,
      preferredLanguage: input.preferredLanguage ?? 'en',
    },
  });
  await logAudit(actorId, 'CREATE', 'user', String(user.id), { mobileNo: user.mobileNo, role: user.role });
  return publicUser(user);
}

export async function updateUser(id: number, input: z.infer<typeof updateUserSchema>, actorId: number) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  if (input.mobileNo && input.mobileNo !== user.mobileNo) await assertMobileFree(input.mobileNo, id);

  const updated = await prisma.user.update({
    where: { id },
    data: {
      ...(input.mobileNo ? { mobileNo: input.mobileNo } : {}),
      ...(input.name ? { name: input.name } : {}),
      ...(input.role ? { role: input.role } : {}),
      ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
      ...(input.preferredLanguage ? { preferredLanguage: input.preferredLanguage } : {}),
    },
  });
  await logAudit(actorId, 'UPDATE', 'user', String(id), { mobileNo: updated.mobileNo, role: updated.role });
  return publicUser(updated);
}

/** Owner sets or resets a staff member's MPIN. Also unlocks the login. */
export async function setUserMpin(id: number, mpin: string, actorId: number) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  const updated = await prisma.user.update({
    where: { id },
    data: { mpinHash: await hashMpin(mpin), failedLogins: 0, lockedUntil: null },
  });
  await logAudit(actorId, 'RESET_MPIN', 'user', String(id));
  return publicUser(updated);
}

/** A signed-in user changes their own MPIN; the current one is checked first. */
export async function changeOwnMpin(userId: number, currentMpin: string, newMpin: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  if (!(await checkMpin(currentMpin, user.mpinHash))) {
    throw new AppError(422, 'WRONG_MPIN', 'Current MPIN is wrong');
  }
  if (currentMpin === newMpin) throw new AppError(422, 'VALIDATION_ERROR', 'Choose a different MPIN');
  await prisma.user.update({
    where: { id: userId },
    data: { mpinHash: await hashMpin(newMpin), failedLogins: 0, lockedUntil: null },
  });
  await logAudit(userId, 'CHANGE_MPIN', 'user', String(userId));
  return { changed: true };
}

export async function setUserActive(id: number, isActive: boolean, actorId: number) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  if (user.id === actorId && !isActive) {
    throw new AppError(400, 'SELF_DEACTIVATE', 'Cannot deactivate your own account');
  }

  const updated = await prisma.user.update({ where: { id }, data: { isActive } });
  await logAudit(actorId, isActive ? 'ACTIVATE' : 'DEACTIVATE', 'user', String(id));

  return {
    id: updated.id,
    isActive: updated.isActive,
  };
}

export async function listUsers() {
  const rows = await prisma.user.findMany({
    include: { branch: { select: { name: true, code: true } } },
    orderBy: { name: 'asc' },
  });
  return rows.map((u) => ({
    ...publicUser(u),
    branchName: u.branch?.name ?? null,
    preferredLanguage: u.preferredLanguage,
    createdOn: u.createdOn.toISOString(),
  }));
}

export function listRoles() {
  return {
    roles: getRolePermissionsMatrix(),
    permissions: ALL_PERMISSIONS,
  };
}

/**
 * Name and logo of the shop whose sub-domain the login page is on (null on a shared address),
 * so staff can see they are signing in to the right shop.
 */
export async function hostShopInfo(hostShop?: string | null) {
  if (!hostShop) return null;
  const tenantId = await tenantIdForSlug(hostShop);
  if (!tenantId) return null;
  const t = await basePrisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, status: true } });
  if (!t || t.status === 'cancelled' || t.status === 'provisioning') return null;
  return runWithTenant(tenantId, async () => {
    const org = await prisma.organizationSettings.findFirst({ select: { companyName: true, supportedLanguages: true } });
    return { slug: hostShop, name: org?.companyName || t.name, languages: supportedLanguages(org?.supportedLanguages ?? null) };
  });
}
