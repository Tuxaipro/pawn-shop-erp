import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requirePermission, resolveBranchId } from '../../middleware/auth.js';
import { AppError } from '../../shared/errors.js';
import { sendSuccess } from '../../shared/response.js';
import * as upi from './upi.service.js';

export const upiRouter = Router();

const statementUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

const idParam = (v: unknown) => z.coerce.number().int().positive().parse(v);
const user = (req: Parameters<typeof resolveBranchId>[0]) => ({ id: req.user!.sub, branchIds: req.tenant!.branchIds });

upiRouter.get('/settings', async (req, res, next) => {
  try {
    const q = z.object({ branchId: z.coerce.number().int().positive().optional() }).parse(req.query);
    sendSuccess(res, await upi.getBranchUpi(resolveBranchId(req, q.branchId)));
  } catch (e) {
    next(e);
  }
});

upiRouter.put('/settings', requirePermission('branches.write'), async (req, res, next) => {
  try {
    const body = z
      .object({
        branchId: z.number().int().positive().optional(),
        upiVpa: z.string().trim().max(100).default(''),
        upiPayeeName: z.string().trim().max(100).default(''),
        upiEnabled: z.boolean(),
      })
      .parse(req.body);
    sendSuccess(res, await upi.updateBranchUpi(resolveBranchId(req, body.branchId), body));
  } catch (e) {
    next(e);
  }
});

upiRouter.get('/due/:loanId', async (req, res, next) => {
  try {
    const q = z.object({ branchId: z.coerce.number().int().positive().optional() }).parse(req.query);
    const d = await upi.dueToday(idParam(req.params.loanId), resolveBranchId(req, q.branchId));
    sendSuccess(res, { interest: d.interest, closure: d.closure, principal: d.principal });
  } catch (e) {
    next(e);
  }
});

upiRouter.post('/intents', requirePermission('interest.write'), async (req, res, next) => {
  try {
    const body = z
      .object({
        loanId: z.number().int().positive(),
        branchId: z.number().int().positive().optional(),
        purpose: z.enum(['interest', 'part_payment', 'closure']),
        amount: z.number().positive().optional(),
      })
      .parse(req.body);
    const intent = await upi.createIntent({
      ...body,
      branchId: resolveBranchId(req, body.branchId),
      source: 'counter',
      userId: req.user!.sub,
    });
    sendSuccess(res, intent, 201);
  } catch (e) {
    next(e);
  }
});

upiRouter.get('/intents', async (req, res, next) => {
  try {
    const q = z
      .object({
        status: z.enum(['pending', 'created', 'submitted', 'confirmed', 'rejected', 'expired']).optional(),
        branchId: z.coerce.number().int().positive().optional(),
        page: z.coerce.number().int().positive().default(1),
        limit: z.coerce.number().int().positive().max(100).default(30),
      })
      .parse(req.query);
    const branchId = q.branchId ? resolveBranchId(req, q.branchId) : req.user!.branchId ?? undefined;
    sendSuccess(res, await upi.listIntents({ ...q, branchId, branchIds: req.tenant!.branchIds }));
  } catch (e) {
    next(e);
  }
});

upiRouter.get('/intents/count', async (req, res, next) => {
  try {
    const ids = req.user!.branchId ? [req.user!.branchId] : req.tenant!.branchIds;
    sendSuccess(res, { submitted: await upi.pendingCount(ids) });
  } catch (e) {
    next(e);
  }
});

upiRouter.get('/intents/:id', async (req, res, next) => {
  try {
    sendSuccess(res, await upi.getIntent(idParam(req.params.id), req.tenant!.branchIds));
  } catch (e) {
    next(e);
  }
});

upiRouter.post('/intents/:id/confirm', requirePermission('interest.write'), async (req, res, next) => {
  try {
    const { utr } = z.object({ utr: z.string().max(40) }).parse(req.body);
    sendSuccess(res, await upi.confirmIntent(idParam(req.params.id), utr, user(req)));
  } catch (e) {
    next(e);
  }
});

// Bank statement (.csv / .xlsx): suggest which pending requests it pays. Nothing is saved.
upiRouter.post('/statement/match', requirePermission('interest.write'), statementUpload.single('file'), async (req, res, next) => {
  try {
    const q = z.object({ branchId: z.coerce.number().int().positive().optional() }).parse(req.query);
    if (!req.file) throw new AppError(422, 'VALIDATION_ERROR', 'Choose the statement file');
    sendSuccess(res, await upi.matchBankStatement(req.file.buffer, req.file.originalname, resolveBranchId(req, q.branchId)));
  } catch (e) {
    next(e);
  }
});

upiRouter.post('/statement/confirm', requirePermission('interest.write'), async (req, res, next) => {
  try {
    const { items } = z
      .object({ items: z.array(z.object({ intentId: z.number().int().positive(), utr: z.string().max(40) })).min(1).max(200) })
      .parse(req.body);
    sendSuccess(res, await upi.confirmMatches(items, user(req)));
  } catch (e) {
    next(e);
  }
});

upiRouter.post('/intents/:id/reject', requirePermission('interest.write'), async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().max(300) }).parse(req.body);
    sendSuccess(res, await upi.rejectIntent(idParam(req.params.id), reason, user(req)));
  } catch (e) {
    next(e);
  }
});

upiRouter.post('/loans/:loanId/release', requirePermission('renewals.write'), async (req, res, next) => {
  try {
    const q = z.object({ branchId: z.coerce.number().int().positive().optional() }).parse(req.query);
    sendSuccess(res, await upi.markReleased(idParam(req.params.loanId), resolveBranchId(req, q.branchId), req.user!.sub));
  } catch (e) {
    next(e);
  }
});

upiRouter.get('/reports/collections', requirePermission('reports.read'), async (req, res, next) => {
  try {
    const q = z
      .object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
      .parse(req.query);
    const ids = req.user!.branchId ? [req.user!.branchId] : req.tenant!.branchIds;
    sendSuccess(res, await upi.upiCollectionsReport(q.from, q.to, ids));
  } catch (e) {
    next(e);
  }
});
