import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../lib/audit.js';
import { permissionsFor, requireAdmin, signAdminToken, verifyAdminToken, type AdminRole } from '../lib/auth.js';
import { decryptField, encryptField } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';
import { hashMpin, lockedMessage, mpinProblem, MPIN_LOCK_MINUTES, MPIN_MAX_TRIES, normalizeMobile } from '../lib/mpin.js';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { newTotpSecret, otpauthUri, verifyTotp } from '../lib/totp.js';

export const adminAuthRouter = Router();

const failures = new Map<string, { n: number; at: number }>();
function tooMany(key: string, max = 8) {
  const f = failures.get(key);
  return !!f && Date.now() - f.at < 15 * 60_000 && f.n >= max;
}
function fail(key: string) {
  const f = failures.get(key);
  if (!f || Date.now() - f.at > 15 * 60_000) failures.set(key, { n: 1, at: Date.now() });
  else f.n++;
}

function session(u: { id: number; role: string; name: string; mobile: string | null; totpEnabled: boolean }) {
  return {
    token: signAdminToken({ sub: u.id, role: u.role as AdminRole, name: u.name }),
    user: { id: u.id, name: u.name, mobile: u.mobile, role: u.role, totpEnabled: u.totpEnabled, permissions: permissionsFor(u.role) },
  };
}

const WRONG = 'Wrong mobile number or MPIN';

/** Mobile + 6-digit MPIN. 5 wrong MPINs lock the member's sign-in for 15 minutes. */
adminAuthRouter.post('/login', async (req, res, next) => {
  try {
    const b = z.object({ mobile: z.string().max(20), mpin: z.string().max(10) }).parse(req.body);
    const mobile = normalizeMobile(b.mobile);
    const key = `ip:${req.ip}`;
    if (tooMany(key, 30)) throw new AppError(429, 'RATE_LIMITED', 'Too many tries. Wait 15 minutes.');
    const u = mobile ? await prisma.adminUser.findUnique({ where: { mobile } }) : null;
    if (u?.mpinLockedUntil && u.mpinLockedUntil > new Date()) throw new AppError(429, 'LOCKED', lockedMessage(u.mpinLockedUntil));
    if (!u || !u.isActive || !u.mpinHash || !/^\d{6}$/.test(b.mpin) || !(await bcrypt.compare(b.mpin, u.mpinHash))) {
      fail(key);
      if (u && u.isActive && u.mpinHash) {
        const n = u.mpinFailed + 1;
        const lockedUntil = n >= MPIN_MAX_TRIES ? new Date(Date.now() + MPIN_LOCK_MINUTES * 60_000) : null;
        await prisma.adminUser.update({ where: { id: u.id }, data: { mpinFailed: lockedUntil ? 0 : n, mpinLockedUntil: lockedUntil } });
        if (lockedUntil) {
          await audit(u.id, 'LOGIN_LOCKED', 'admin_user', u.id);
          throw new AppError(429, 'LOCKED', lockedMessage(lockedUntil));
        }
      }
      throw new AppError(401, 'INVALID_CREDENTIALS', WRONG);
    }
    if (u.mpinFailed || u.mpinLockedUntil) await prisma.adminUser.update({ where: { id: u.id }, data: { mpinFailed: 0, mpinLockedUntil: null } });
    if (u.totpEnabled) {
      return sendSuccess(res, { totpRequired: true, pendingToken: signAdminToken({ sub: u.id, role: u.role as AdminRole, name: u.name, stage: 'pending_totp' }, '5m') });
    }
    await audit(u.id, 'LOGIN', 'admin_user', u.id);
    sendSuccess(res, session(u));
  } catch (e) {
    next(e);
  }
});

adminAuthRouter.post('/login/totp', async (req, res, next) => {
  try {
    const b = z.object({ pendingToken: z.string(), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    let p;
    try {
      p = verifyAdminToken(b.pendingToken);
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Start again');
    }
    if (p.stage !== 'pending_totp') throw new AppError(401, 'INVALID_TOKEN', 'Start again');
    const key = `totp:${p.sub}`;
    if (tooMany(key)) throw new AppError(429, 'LOCKED', 'Too many tries. Wait 15 minutes.');
    const u = await prisma.adminUser.findUniqueOrThrow({ where: { id: p.sub } });
    if (!u.totpSecret || !verifyTotp(decryptField(u.totpSecret), b.code)) {
      fail(key);
      throw new AppError(401, 'WRONG_CODE', 'Wrong code');
    }
    await audit(u.id, 'LOGIN', 'admin_user', u.id, { totp: true });
    sendSuccess(res, session(u));
  } catch (e) {
    next(e);
  }
});

adminAuthRouter.get('/me', requireAdmin, async (req, res, next) => {
  try {
    const u = await prisma.adminUser.findUniqueOrThrow({ where: { id: req.admin!.sub } });
    sendSuccess(res, session(u).user);
  } catch (e) {
    next(e);
  }
});

/** 2-step sign-in: make a secret, show it as a QR in the authenticator app, then confirm with a code. */
adminAuthRouter.post('/totp/setup', requireAdmin, async (req, res, next) => {
  try {
    const u = await prisma.adminUser.findUniqueOrThrow({ where: { id: req.admin!.sub } });
    const secret = newTotpSecret();
    await prisma.adminUser.update({ where: { id: u.id }, data: { totpSecret: encryptField(secret), totpEnabled: false } });
    sendSuccess(res, { secret, uri: otpauthUri(secret, u.mobile ?? u.name) });
  } catch (e) {
    next(e);
  }
});

adminAuthRouter.post('/totp/enable', requireAdmin, async (req, res, next) => {
  try {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const u = await prisma.adminUser.findUniqueOrThrow({ where: { id: req.admin!.sub } });
    if (!u.totpSecret || !verifyTotp(decryptField(u.totpSecret), code)) throw new AppError(401, 'WRONG_CODE', 'Wrong code');
    await prisma.adminUser.update({ where: { id: u.id }, data: { totpEnabled: true } });
    await audit(u.id, 'TOTP_ENABLED', 'admin_user', u.id);
    sendSuccess(res, { totpEnabled: true });
  } catch (e) {
    next(e);
  }
});

/** A signed-in member changes their own MPIN (current + new). */
adminAuthRouter.post('/mpin', requireAdmin, async (req, res, next) => {
  try {
    const b = z.object({ current: z.string().max(10), next: z.string().max(10) }).parse(req.body);
    const u = await prisma.adminUser.findUniqueOrThrow({ where: { id: req.admin!.sub } });
    if (!u.mpinHash || !(await bcrypt.compare(b.current, u.mpinHash))) throw new AppError(401, 'INVALID_CREDENTIALS', 'Current MPIN is wrong');
    const problem = mpinProblem(b.next);
    if (problem) throw new AppError(422, 'VALIDATION_ERROR', problem);
    if (b.next === b.current) throw new AppError(422, 'VALIDATION_ERROR', 'Choose a different MPIN');
    await prisma.adminUser.update({ where: { id: u.id }, data: { mpinHash: await hashMpin(b.next), mpinFailed: 0, mpinLockedUntil: null } });
    await audit(u.id, 'MPIN_CHANGED', 'admin_user', u.id);
    sendSuccess(res, { ok: true });
  } catch (e) {
    next(e);
  }
});
