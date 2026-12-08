import { Router } from 'express';
import { z } from 'zod';
import { resolveBranchId } from '../../middleware/auth.js';
import { sendSuccess } from '../../shared/response.js';
import {
  batchBankDepositSchema,
  batchQuoteQuerySchema,
  createBankDepositSchema,
  depositQuoteQuerySchema,
  listBankDepositsQuerySchema,
  releaseFromBatchSchema,
  settleBankDepositSchema,
  updateMaturitySchema,
} from './repledge.schema.js';
import * as repledgeService from './repledge.service.js';

export const repledgeRouter = Router();

function branchFromQuery(req: Parameters<typeof resolveBranchId>[0]) {
  const raw = req.query.branchId;
  return resolveBranchId(
    req,
    raw ? z.coerce.number().int().positive().parse(raw) : undefined
  );
}

repledgeRouter.get('/eligible-loans', async (req, res, next) => {
  try {
    const branchId = branchFromQuery(req);
    const search = req.query.search as string | undefined;
    const page = z.coerce.number().int().positive().default(1).parse(req.query.page);
    const limit = z.coerce.number().int().positive().max(50).default(20).parse(req.query.limit);
    const data = await repledgeService.listEligibleLoans(branchId, search, page, limit);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

repledgeRouter.get('/', async (req, res, next) => {
  try {
    const query = listBankDepositsQuerySchema.parse(req.query);
    const branchId = branchFromQuery(req);
    const data = await repledgeService.listBankDeposits({ ...query, branchId });
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

repledgeRouter.get('/batches', async (req, res, next) => {
  try {
    const status = req.query.status === 'open' || req.query.status === 'closed' ? req.query.status : undefined;
    sendSuccess(res, await repledgeService.listBatches(branchFromQuery(req), status));
  } catch (e) {
    next(e);
  }
});

repledgeRouter.get('/batches/:batchId', async (req, res, next) => {
  try {
    sendSuccess(res, await repledgeService.getBatch(Number(req.params.batchId), branchFromQuery(req)));
  } catch (e) {
    next(e);
  }
});

/** Suggested payoff (principal + interest to date) for releasing some pledges of a batch. */
repledgeRouter.get('/batches/:batchId/quote', async (req, res, next) => {
  try {
    const q = batchQuoteQuerySchema.parse(req.query);
    sendSuccess(res, await repledgeService.quoteBatchRelease(Number(req.params.batchId), branchFromQuery(req), q.depositIds, q.releaseDate));
  } catch (e) {
    next(e);
  }
});

repledgeRouter.post('/batches/:batchId/release', async (req, res, next) => {
  try {
    const body = releaseFromBatchSchema.parse(req.body);
    const data = await repledgeService.releaseFromBatch(Number(req.params.batchId), branchFromQuery(req), body, req.user?.sub);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

repledgeRouter.patch('/batches/:batchId/maturity', async (req, res, next) => {
  try {
    const { maturityDate } = updateMaturitySchema.parse(req.body);
    sendSuccess(res, await repledgeService.updateBatchMaturity(Number(req.params.batchId), branchFromQuery(req), maturityDate));
  } catch (e) {
    next(e);
  }
});

repledgeRouter.patch('/:id/maturity', async (req, res, next) => {
  try {
    const { maturityDate } = updateMaturitySchema.parse(req.body);
    sendSuccess(res, await repledgeService.updateDepositMaturity(Number(req.params.id), branchFromQuery(req), maturityDate));
  } catch (e) {
    next(e);
  }
});

repledgeRouter.post('/batch', async (req, res, next) => {
  try {
    const body = batchBankDepositSchema.parse(req.body);
    const branchId = resolveBranchId(req, req.body.branchId);
    const data = await repledgeService.createBankDepositBatch(body, branchId, req.user?.sub);
    sendSuccess(res, data, 201);
  } catch (e) {
    next(e);
  }
});

repledgeRouter.post('/', async (req, res, next) => {
  try {
    const body = createBankDepositSchema.parse(req.body);
    const branchId = resolveBranchId(req, req.body.branchId);
    const data = await repledgeService.createBankDeposit(body, branchId, req.user?.sub);
    sendSuccess(res, data, 201);
  } catch (e) {
    next(e);
  }
});

/** Suggested payoff for releasing one pledge on a date. */
repledgeRouter.get('/:id/quote', async (req, res, next) => {
  try {
    const q = depositQuoteQuerySchema.parse(req.query);
    sendSuccess(res, await repledgeService.quoteDeposit(Number(req.params.id), branchFromQuery(req), q.closingDate, q.ratePercent));
  } catch (e) {
    next(e);
  }
});

repledgeRouter.post('/:id/settle', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const branchId = branchFromQuery(req);
    const body = settleBankDepositSchema.parse(req.body);
    const data = await repledgeService.settleBankDeposit(id, branchId, body, req.user?.sub);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});
