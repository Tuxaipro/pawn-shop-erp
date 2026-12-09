import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { resolveBranchId } from '../../middleware/auth.js';
import type { AppUserRole } from '../../lib/rbac.js';
import { AppError } from '../../shared/errors.js';
import { sendSuccess } from '../../shared/response.js';
import {
  cashAvailableQuerySchema,
  createVendorSchema,
  updateVendorTxnSchema,
  ledgerQuerySchema,
  listVendorsQuerySchema,
  setActiveSchema,
  updateVendorSchema,
  vendorBillSchema,
  vendorPaymentSchema,
} from './vendor.schema.js';
import * as vendorService from './vendor.service.js';

export const vendorRouter = Router();

/** Owner, branch manager and accountant manage vendors; the auditor only reads. */
const MANAGE: AppUserRole[] = ['SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT'];
const READ: AppUserRole[] = [...MANAGE, 'AUDITOR'];

function allow(roles: AppUserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    if (!roles.includes(req.user.role)) return next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
    next();
  };
}

const idParam = z.coerce.number().int().positive();

/** Loads the vendor and checks it is in the branch this user works on. */
async function vendorInBranch(req: Request) {
  const id = idParam.parse(req.params.id);
  const v = await vendorService.getVendorOrThrow(id);
  if (resolveBranchId(req, v.branchId) !== v.branchId) {
    throw new AppError(404, 'NOT_FOUND', 'Vendor not found');
  }
  return id;
}

vendorRouter.use(allow(READ));

vendorRouter.get('/', async (req, res, next) => {
  try {
    const raw = req.query.branchId;
    const branchId = resolveBranchId(req, raw ? idParam.parse(raw) : undefined);
    const q = listVendorsQuerySchema.parse(req.query);
    sendSuccess(res, await vendorService.listVendors(branchId, q.includeInactive));
  } catch (e) {
    next(e);
  }
});

/** Drawer cash expected on a date, so the payment form can warn before a cash payment. */
vendorRouter.get('/cash-available', async (req, res, next) => {
  try {
    const raw = req.query.branchId;
    const branchId = resolveBranchId(req, raw ? idParam.parse(raw) : undefined);
    const q = cashAvailableQuerySchema.parse(req.query);
    sendSuccess(res, await vendorService.cashAvailable(branchId, q.date));
  } catch (e) {
    next(e);
  }
});

vendorRouter.post('/', allow(MANAGE), async (req, res, next) => {
  try {
    const body = createVendorSchema.parse(req.body);
    const branchId = resolveBranchId(req, body.branchId);
    sendSuccess(res, await vendorService.createVendor(branchId, body, req.user?.sub), 201);
  } catch (e) {
    next(e);
  }
});

vendorRouter.get('/:id', async (req, res, next) => {
  try {
    const id = await vendorInBranch(req);
    sendSuccess(res, await vendorService.getVendor(id));
  } catch (e) {
    next(e);
  }
});

vendorRouter.put('/:id', allow(MANAGE), async (req, res, next) => {
  try {
    const id = await vendorInBranch(req);
    const body = updateVendorSchema.parse(req.body);
    sendSuccess(res, await vendorService.updateVendor(id, body));
  } catch (e) {
    next(e);
  }
});

/** Deactivate (or reactivate) a vendor. */
vendorRouter.post('/:id/active', allow(MANAGE), async (req, res, next) => {
  try {
    const id = await vendorInBranch(req);
    const body = setActiveSchema.parse(req.body);
    sendSuccess(res, await vendorService.setVendorActive(id, body.isActive));
  } catch (e) {
    next(e);
  }
});

vendorRouter.get('/:id/ledger', async (req, res, next) => {
  try {
    const id = await vendorInBranch(req);
    const q = ledgerQuerySchema.parse(req.query);
    sendSuccess(res, await vendorService.getVendorLedger(id, q.fromDate, q.toDate));
  } catch (e) {
    next(e);
  }
});

vendorRouter.post('/:id/bills', allow(MANAGE), async (req, res, next) => {
  try {
    const id = await vendorInBranch(req);
    const body = vendorBillSchema.parse(req.body);
    sendSuccess(res, await vendorService.addTransaction(id, 'bill', body, req.user?.sub), 201);
  } catch (e) {
    next(e);
  }
});

vendorRouter.post('/:id/payments', allow(MANAGE), async (req, res, next) => {
  try {
    const id = await vendorInBranch(req);
    const body = vendorPaymentSchema.parse(req.body);
    sendSuccess(res, await vendorService.addTransaction(id, 'payment', body, req.user?.sub), 201);
  } catch (e) {
    next(e);
  }
});

/** Correct a bill or payment (the GL entry is reversed and posted again; audit-logged). */
vendorRouter.put('/:id/transactions/:txnId', allow(MANAGE), async (req, res, next) => {
  try {
    const id = await vendorInBranch(req);
    const txnId = idParam.parse(req.params.txnId);
    const body = updateVendorTxnSchema.parse(req.body);
    sendSuccess(res, await vendorService.updateTransaction(id, txnId, body, req.user!.sub));
  } catch (e) {
    next(e);
  }
});

/** Delete a bill or payment (the GL entry is reversed; audit-logged). */
vendorRouter.delete('/:id/transactions/:txnId', allow(MANAGE), async (req, res, next) => {
  try {
    const id = await vendorInBranch(req);
    const txnId = idParam.parse(req.params.txnId);
    sendSuccess(res, await vendorService.deleteTransaction(id, txnId, req.user!.sub));
  } catch (e) {
    next(e);
  }
});
