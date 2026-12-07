import { tenantIdForSlug } from '../../lib/shop-host.js';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import type { AppUserRole } from '../../lib/rbac.js';
import { basePrisma, prisma } from '../../lib/prisma.js';
import { getTenantStatus } from '../../lib/tenant-cache.js';
import { requireTenantId, runWithTenant } from '../../lib/tenant-context.js';
import { assertWithinLimit } from '../../lib/entitlements.js';
import { signToken } from '../../lib/jwt.js';
import { logAudit } from '../../lib/audit.service.js';
import { getRolePermissionsMatrix, ALL_PERMISSIONS } from '../../lib/rbac.js';
import { AppError } from '../../shared/errors.js';
import { getSessionTimeoutMinutes, supportedLanguages } from '../settings/organization.service.js';
import type { createUserSchema, updateUserSchema } from './auth.schema.js';
import type { z } from 'zod';

export async function login(email: string, password: string, hostShop?: string | null) {
  // Email is unique across all shops, so the lookup runs before a shop is known.
  const user = await basePrisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || !user.isActive) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  // On a shop's own sub-domain only that shop's staff can sign in (same answer as a wrong password).
  if (hostShop && (await tenantIdForSlug(hostShop)) !== user.tenantId) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');

  return issueSession(user);
}

type SessionUser = {
  id: number;
  tenantId: number;
  email: string;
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
        email: user.email,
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
        email: user.email,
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
    email: user.email,
    name: user.name,
    role: user.role,
    branchId: user.branchId,
    branch: user.branch,
    preferredLanguage: user.preferredLanguage,
    isActive: user.isActive,
    sessionTimeoutMinutes,
  };
}

export async function createUser(
  input: z.infer<typeof createUserSchema>,
  actorId: number
) {
  // Email is unique across all shops.
  const existing = await basePrisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
  if (existing) throw new AppError(409, 'DUPLICATE_EMAIL', 'Email already registered');
  await assertWithinLimit(requireTenantId(), 'staff', await prisma.user.count({ where: { isActive: true } }));

  const passwordHash = await bcrypt.hash(input.password, 10);
  const user = await prisma.user.create({
    data: {
      email: input.email.toLowerCase(),
      passwordHash,
      name: input.name,
      role: input.role,
      branchId: input.branchId ?? null,
      preferredLanguage: input.preferredLanguage ?? 'en',
    },
  });

  await logAudit(actorId, 'CREATE', 'user', String(user.id), {
    email: user.email,
    role: user.role,
  });

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    branchId: user.branchId,
    isActive: user.isActive,
  };
}

export async function updateUser(
  id: number,
  input: z.infer<typeof updateUserSchema>,
  actorId: number
) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');

  if (input.email && input.email.toLowerCase() !== user.email) {
    const existing = await basePrisma.user.findUnique({
      where: { email: input.email.toLowerCase() },
    });
    if (existing) throw new AppError(409, 'DUPLICATE_EMAIL', 'Email already registered');
  }

  const data: {
    email?: string;
    name?: string;
    role?: typeof user.role;
    branchId?: number | null;
    preferredLanguage?: string;
    passwordHash?: string;
  } = {};

  if (input.email) data.email = input.email.toLowerCase();
  if (input.name) data.name = input.name;
  if (input.role) data.role = input.role;
  if (input.branchId !== undefined) data.branchId = input.branchId;
  if (input.preferredLanguage) data.preferredLanguage = input.preferredLanguage;
  if (input.password) data.passwordHash = await bcrypt.hash(input.password, 10);

  const updated = await prisma.user.update({ where: { id }, data });

  await logAudit(actorId, 'UPDATE', 'user', String(id), {
    email: updated.email,
    role: updated.role,
  });

  return {
    id: updated.id,
    email: updated.email,
    name: updated.name,
    role: updated.role,
    branchId: updated.branchId,
    isActive: updated.isActive,
  };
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
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    branchId: u.branchId,
    branchName: u.branch?.name ?? null,
    isActive: u.isActive,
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
