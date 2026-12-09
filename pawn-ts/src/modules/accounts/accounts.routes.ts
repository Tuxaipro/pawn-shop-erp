import { Router } from 'express';
import { z } from 'zod';
import type { NextFunction, Request, Response } from 'express';
import { hasPermission } from '../../lib/rbac.js';
import { requirePermission, resolveBranchId } from '../../middleware/auth.js';
import { AppError } from '../../shared/errors.js';
import { sendSuccess } from '../../shared/response.js';
import {
  cashAdjustmentSchema,
  cashTransferSchema,
  closeDaySchema,
  createEntrySchema,
  listEntriesQuerySchema,
  openingBalanceSchema,
  shopBankDepositSchema,
  vaultMoveSchema,
} from './accounts.schema.js';
import * as accountsService from './accounts.service.js';

export const accountsRouter = Router();

/** Cash book, transfers and deposits: staff who handle cash, plus report readers (accountant, auditor). */
function canReadCash(req: Request, _res: Response, next: NextFunction) {
  const role = req.user?.role;
  if (!role) return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
  if (hasPermission(role, 'accounts.write') || hasPermission(role, 'reports.read')) return next();
  next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
}

/** Changes that can hide a shortage (opening balance, adjustments): owner or branch manager only. */
function ownerOrManager(req: Request, _res: Response, next: NextFunction) {
  if (['SUPER_ADMIN', 'BRANCH_MANAGER'].includes(req.user?.role ?? '')) return next();
  next(new AppError(403, 'FORBIDDEN', 'Only the owner or branch manager can do this'));
}

const canWriteCash = requirePermission('accounts.write');

function branchFromQuery(req: Parameters<typeof resolveBranchId>[0]) {
  const raw = req.query.branchId;
  return resolveBranchId(
    req,
    raw ? z.coerce.number().int().positive().parse(raw) : undefined
  );
}

accountsRouter.get('/entries', canReadCash, async (req, res, next) => {
  try {
    const query = listEntriesQuerySchema.parse(req.query);
    const branchId = branchFromQuery(req);
    const data = await accountsService.listEntries({ ...query, branchId });
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

accountsRouter.get('/summary', canReadCash, async (req, res, next) => {
  try {
    const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(req.query.date);
    const branchId = branchFromQuery(req);
    const data = await accountsService.getDailySummary(date, branchId);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

accountsRouter.get('/cash-position', canReadCash, async (req, res, next) => {
  try {
    const date = z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .parse(req.query.date ?? new Date().toISOString().slice(0, 10));
    const branchId = branchFromQuery(req);
    const data = await accountsService.getDailyBalance(date, branchId);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

accountsRouter.get('/transfers', canReadCash, async (req, res, next) => {
  try {
    const branchId = branchFromQuery(req);
    const fromDate = req.query.fromDate as string | undefined;
    const toDate = req.query.toDate as string | undefined;
    const data = await accountsService.listTransfers(branchId, fromDate, toDate);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

accountsRouter.get('/ledger', canReadCash, async (req, res, next) => {
  try {
    const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(req.query.date);
    const branchId = branchFromQuery(req);
    const data = await accountsService.getUnifiedLedger(date, branchId);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

accountsRouter.post('/entries', canWriteCash, async (req, res, next) => {
  try {
    const body = createEntrySchema.parse(req.body);
    const branchId = resolveBranchId(req, body.branchId);
    const data = await accountsService.createEntry({ ...body, branchId }, req.user?.sub);
    sendSuccess(res, data, 201);
  } catch (e) {
    next(e);
  }
});

accountsRouter.post('/opening-balance', ownerOrManager, async (req, res, next) => {
  try {
    const body = openingBalanceSchema.parse(req.body);
    const branchId = resolveBranchId(req, body.branchId);
    const data = await accountsService.setOpeningBalance(branchId, body);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

accountsRouter.post('/close-day', canWriteCash, async (req, res, next) => {
  try {
    const body = closeDaySchema.parse(req.body);
    const branchId = resolveBranchId(req, body.branchId);
    const data = await accountsService.closeDay(branchId, body, req.user?.sub);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

accountsRouter.post('/transfers', canWriteCash, async (req, res, next) => {
  try {
    const body = cashTransferSchema.parse(req.body);
    const branchId = resolveBranchId(req, body.branchId);
    const data = await accountsService.createTransfer(branchId, body, req.user?.sub);
    sendSuccess(res, data, 201);
  } catch (e) {
    next(e);
  }
});

accountsRouter.get('/shop-deposits', canReadCash, async (req, res, next) => {
  try {
    const branchId = branchFromQuery(req);
    const fromDate = req.query.fromDate as string | undefined;
    const toDate = req.query.toDate as string | undefined;
    const data = await accountsService.listShopBankDeposits(branchId, fromDate, toDate);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

accountsRouter.post('/shop-deposits', canWriteCash, async (req, res, next) => {
  try {
    const body = shopBankDepositSchema.parse(req.body);
    const branchId = resolveBranchId(req, body.branchId);
    const data = await accountsService.createShopBankDeposit(branchId, body, req.user?.sub);
    sendSuccess(res, data, 201);
  } catch (e) {
    next(e);
  }
});

accountsRouter.get('/vault-moves', canReadCash, async (req, res, next) => {
  try {
    const branchId = branchFromQuery(req);
    const fromDate = req.query.fromDate as string | undefined;
    const toDate = req.query.toDate as string | undefined;
    sendSuccess(res, await accountsService.listVaultMoves(branchId, fromDate, toDate));
  } catch (e) {
    next(e);
  }
});

accountsRouter.post('/vault-moves', canWriteCash, async (req, res, next) => {
  try {
    const body = vaultMoveSchema.parse(req.body);
    const branchId = resolveBranchId(req, body.branchId);
    const data = await accountsService.createVaultMove(branchId, body, req.user?.sub);
    sendSuccess(res, data, 201);
  } catch (e) {
    next(e);
  }
});

accountsRouter.get('/adjustments', canReadCash, async (req, res, next) => {
  try {
    const branchId = branchFromQuery(req);
    const fromDate = req.query.fromDate as string | undefined;
    const toDate = req.query.toDate as string | undefined;
    sendSuccess(res, await accountsService.listAdjustments(branchId, fromDate, toDate));
  } catch (e) {
    next(e);
  }
});

/** Cash adjustments: owner or branch manager only. */
accountsRouter.post('/adjustments', ownerOrManager, async (req, res, next) => {
  try {
    if (!['SUPER_ADMIN', 'BRANCH_MANAGER'].includes(req.user?.role ?? '')) {
      throw new AppError(403, 'FORBIDDEN', 'Only the owner or branch manager can adjust cash');
    }
    const body = cashAdjustmentSchema.parse(req.body);
    const branchId = resolveBranchId(req, body.branchId);
    const data = await accountsService.createAdjustment(branchId, body, req.user!.sub);
    sendSuccess(res, data, 201);
  } catch (e) {
    next(e);
  }
});
