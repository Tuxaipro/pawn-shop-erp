import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { getEntitlements, hasFeature } from '../../lib/entitlements.js';
import { verifyPortalToken, type PortalJwtPayload } from '../../lib/jwt.js';
import { prisma } from '../../lib/prisma.js';
import { runWithTenant } from '../../lib/tenant-context.js';
import { AppError } from '../../shared/errors.js';
import { sendSuccess } from '../../shared/response.js';
import { createIntent, getIntent, submitIntent } from '../upi/upi.service.js';
import * as portal from './portal.service.js';
import { pawnTicketPdf } from '../../lib/pawn-ticket-pdf.js';

export const portalRouter = Router();

// Simple per-IP limit for the unauthenticated endpoints (one API instance; a proxy limit is added in production).
const hits = new Map<string, { n: number; at: number }>();
function ipLimit(max: number, windowMs: number) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = `${req.path}|${req.ip}`;
    const now = Date.now();
    const h = hits.get(key);
    if (!h || now - h.at > windowMs) hits.set(key, { n: 1, at: now });
    else if (++h.n > max) return next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again later.'));
    next();
  };
}

declare global {
  namespace Express {
    interface Request {
      portal?: PortalJwtPayload;
    }
  }
}

/** Customer token for this shop; the rest of the request runs in the shop's tenant scope. */
function portalAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(new AppError(401, 'UNAUTHORIZED', 'Please sign in'));
  let p: PortalJwtPayload;
  try {
    p = verifyPortalToken(header.slice(7));
  } catch {
    return next(new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please sign in again.'));
  }
  portal
    .portalTenant(String(req.params.shop))
    .then((t) => {
      if (t.id !== p.tenantId) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
      req.portal = p;
      runWithTenant(t.id, () => next());
    })
    .catch(next);
}

// On a shop's own sub-domain the portal only serves that shop.
portalRouter.param('shop', (req, _res, next, shop) => {
  if (req.hostShop && req.hostShop !== String(shop)) return next(new AppError(404, 'NOT_FOUND', 'Shop not found'));
  next();
});

portalRouter.get('/:shop', async (req, res, next) => {
  try {
    sendSuccess(res, await portal.portalInfo(String(req.params.shop)));
  } catch (e) {
    next(e);
  }
});

portalRouter.post('/:shop/otp', ipLimit(10, 60 * 60_000), async (req, res, next) => {
  try {
    const { mobile } = z.object({ mobile: z.string().max(20) }).parse(req.body);
    sendSuccess(res, await portal.requestOtp(String(req.params.shop), mobile, req.ip));
  } catch (e) {
    next(e);
  }
});

portalRouter.post('/:shop/verify', ipLimit(30, 60 * 60_000), async (req, res, next) => {
  try {
    const body = z.object({ mobile: z.string().max(20), code: z.string().max(10) }).parse(req.body);
    sendSuccess(res, await portal.verifyOtp(String(req.params.shop), body.mobile, body.code.trim()));
  } catch (e) {
    next(e);
  }
});

portalRouter.get('/:shop/loans', portalAuth, async (req, res, next) => {
  try {
    sendSuccess(res, await portal.myLoans(req.portal!.customerIds));
  } catch (e) {
    next(e);
  }
});

portalRouter.get('/:shop/payments', portalAuth, async (req, res, next) => {
  try {
    sendSuccess(res, await portal.myPayments(req.portal!.customerIds));
  } catch (e) {
    next(e);
  }
});

async function ownLoan(req: Request, loanId: number) {
  const loan = await prisma.loan.findFirst({
    where: { id: BigInt(loanId), customerId: { in: req.portal!.customerIds.map((c) => BigInt(c)) } },
    select: { id: true },
  });
  if (!loan) throw new AppError(404, 'LOAN_NOT_FOUND', 'Loan not found');
}

// A PDF copy of the customer's own pawn ticket.
portalRouter.get('/:shop/loans/:loanId/ticket.pdf', portalAuth, async (req, res, next) => {
  try {
    const loanId = z.coerce.number().int().positive().parse(req.params.loanId);
    await ownLoan(req, loanId);
    const pdf = await pawnTicketPdf(BigInt(loanId));
    const loan = await prisma.loan.findUnique({ where: { id: BigInt(loanId) }, select: { invoiceNo: true } });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="pawn-ticket-${loan?.invoiceNo ?? loanId}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(pdf);
  } catch (e) {
    next(e);
  }
});

portalRouter.post('/:shop/loans/:loanId/pay', portalAuth, async (req, res, next) => {
  try {
    if (!hasFeature(await getEntitlements(req.portal!.tenantId), 'upi')) {
      throw new AppError(403, 'NOT_IN_PLAN', 'Online payment is not available at this shop');
    }
    const loanId = z.coerce.number().int().positive().parse(req.params.loanId);
    const body = z
      .object({ purpose: z.enum(['interest', 'part_payment', 'closure']), amount: z.number().positive().optional() })
      .parse(req.body);
    await ownLoan(req, loanId);
    sendSuccess(res, await createIntent({ loanId, purpose: body.purpose, amount: body.amount, source: 'portal' }), 201);
  } catch (e) {
    next(e);
  }
});

portalRouter.get('/:shop/intents/:id', portalAuth, async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    if (!(await isMine(req, id))) throw new AppError(404, 'NOT_FOUND', 'Payment not found');
    const intent = await getIntent(id);
    const { utr: _u, customerMobile: _m, ...rest } = intent;
    sendSuccess(res, rest);
  } catch (e) {
    next(e);
  }
});

async function isMine(req: Request, intentId: number) {
  const n = await prisma.paymentIntent.count({
    where: { id: intentId, customerId: { in: req.portal!.customerIds.map((c) => BigInt(c)) } },
  });
  return n > 0;
}

portalRouter.post('/:shop/intents/:id/paid', portalAuth, async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const { utr } = z.object({ utr: z.string().max(40).optional() }).parse(req.body);
    if (!(await isMine(req, id))) throw new AppError(404, 'NOT_FOUND', 'Payment not found');
    const row = await prisma.paymentIntent.findUniqueOrThrow({ where: { id }, select: { customerId: true } });
    sendSuccess(res, await submitIntent(id, row.customerId, utr || undefined));
  } catch (e) {
    next(e);
  }
});
