import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../lib/audit.js';
import { permissionsFor, requireAdmin, signAdminToken, verifyAdminToken, type AdminRole } from '../lib/auth.js';
import { decryptField, encryptField } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { newTotpSecret, otpauthUri, verifyTotp } from '../lib/totp.js';

export const adminAuthRouter = Router();

const failures = new Map<string, { n: number; at: number }>();
function tooMany(key: string) {
  const f = failures.get(key);
  return !!f && Date.now() - f.at < 15 * 60_000 && f.n >= 8;
}
function fail(key: string) {
  const f = failures.get(key);
  if (!f || Date.now() - f.at > 15 * 60_000) failures.set(key, { n: 1, at: Date.now() });
  else f.n++;
}

function session(u: { id: number; role: string; name: string; email: string; totpEnabled: boolean }) {
  return {
    token: signAdminToken({ sub: u.id, role: u.role as AdminRole, name: u.name }),
    user: { id: u.id, name: u.name, email: u.email, role: u.role, totpEnabled: u.totpEnabled, permissions: permissionsFor(u.role) },
  };
}

adminAuthRouter.post('/login', async (req, res, next) => {
  try {
    const b = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) }).parse(req.body);
    if (tooMany(b.email)) throw new AppError(429, 'LOCKED', 'Too many tries. Wait 15 minutes.');
    const u = await prisma.adminUser.findUnique({ where: { email: b.email } });
    if (!u || !u.isActive || !(await bcrypt.compare(b.password, u.passwordHash))) {
      fail(b.email);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Wrong email or password');
    }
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
    sendSuccess(res, { secret, uri: otpauthUri(secret, u.email) });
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

adminAuthRouter.post('/password', requireAdmin, async (req, res, next) => {
  try {
    const b = z.object({ current: z.string(), next: z.string().min(10).max(200) }).parse(req.body);
    const u = await prisma.adminUser.findUniqueOrThrow({ where: { id: req.admin!.sub } });
    if (!(await bcrypt.compare(b.current, u.passwordHash))) throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is wrong');
    await prisma.adminUser.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(b.next, 10) } });
    await audit(u.id, 'PASSWORD_CHANGED', 'admin_user', u.id);
    sendSuccess(res, { ok: true });
  } catch (e) {
    next(e);
  }
});
