import { Router } from 'express';
import { z } from 'zod';
import { runWithApproval } from '../approvals/with-approval.js';
import { resolveBranchId } from '../../middleware/auth.js';
import { sendSuccess } from '../../shared/response.js';
import { closeLoanSchema, markDefaultSchema, renewLoanSchema } from './renewal.schema.js';
import * as renewalService from './renewal.service.js';

export const renewalRouter = Router();

function branchFromQuery(req: Parameters<typeof resolveBranchId>[0]) {
  const raw = req.query.branchId;
  return resolveBranchId(
    req,
    raw ? z.coerce.number().int().positive().parse(raw) : undefined
  );
}

renewalRouter.get('/defaults', async (req, res, next) => {
  try {
    const page = z.coerce.number().int().positive().default(1).parse(req.query.page);
    const limit = z.coerce.number().int().positive().max(100).default(20).parse(req.query.limit);
    const branchId = branchFromQuery(req);
    const data = await renewalService.listDefaultLoans(branchId, page, limit);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

renewalRouter.get('/preview/:loanId', async (req, res, next) => {
  try {
    const loanId = Number(req.params.loanId);
    const branchId = branchFromQuery(req);
    const asOf = req.query.asOf as string | undefined;
    const data = await renewalService.getSettlementPreview(loanId, branchId, asOf);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

renewalRouter.post('/:loanId/close', async (req, res, next) => {
  try {
    const loanId = Number(req.params.loanId);
    const branchId = branchFromQuery(req);
    const body = closeLoanSchema.parse(req.body);
    const { securityPin: _pin, ...input } = body;
    await runWithApproval(
      req,
      res,
      {
        action: 'loan.close',
        entity: 'loan',
        entityId: loanId,
        branchId,
        summary: `Close loan ${loanId}, discount ₹${(body.interestDisAmt ?? 0).toLocaleString('en-IN')}`,
        amount: body.interestDisAmt ?? 0,
        payload: { loanId, branchId, input },
      },
      (ctx) =>
        renewalService.closeLoan(
          loanId,
          branchId,
          body.settledAmount,
          body.loanSettledDate,
          body.securityPin,
          body.interestDisAmt,
          req.user?.sub,
          ctx
        )
    );
  } catch (e) {
    next(e);
  }
});

renewalRouter.post('/:loanId/renew', async (req, res, next) => {
  try {
    const loanId = Number(req.params.loanId);
    const branchId = branchFromQuery(req);
    const body = renewLoanSchema.parse(req.body);
    const { securityPin: _pin, ...input } = body;
    await runWithApproval(
      req,
      res,
      {
        action: 'loan.renew',
        entity: 'loan',
        entityId: loanId,
        branchId,
        summary: `Renew loan ${loanId} as receipt ${body.newInvoiceNo} for ₹${body.newLoanAmount.toLocaleString('en-IN')}${body.renewalFee ? `, fee ₹${body.renewalFee.toLocaleString('en-IN')}` : ''}`,
        amount: body.newLoanAmount,
        payload: { loanId, branchId, input },
        successStatus: 201,
      },
      (ctx) => renewalService.renewLoan(loanId, branchId, body, body.securityPin, req.user?.sub, ctx)
    );
  } catch (e) {
    next(e);
  }
});

renewalRouter.patch('/:loanId/default', async (req, res, next) => {
  try {
    const loanId = Number(req.params.loanId);
    const branchId = branchFromQuery(req);
    const body = markDefaultSchema.parse(req.body);
    const data = await renewalService.setDefaultStatus(loanId, branchId, body.defaultStatus);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});
