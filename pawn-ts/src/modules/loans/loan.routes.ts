import { Router } from 'express';
import { z } from 'zod';
import { runWithApproval } from '../approvals/with-approval.js';
import { resolveBranchId } from '../../middleware/auth.js';
import { upload } from '../customers/customer.upload.js';
import { sendSuccess } from '../../shared/response.js';
import * as commodityService from '../commodities/commodity.service.js';
import {
  calculateInterestQuerySchema,
  checkInvoiceQuerySchema,
  createLoanSchema,
  deleteLoanSchema,
  listLoansQuerySchema,
  updateLoanSchema,
  valuationSchema,
} from './loan.schema.js';
import * as loanService from './loan.service.js';
import * as reloanService from './reloan.service.js';

export const loanRouter = Router();

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function branchFromQuery(req: Parameters<typeof resolveBranchId>[0]) {
  const raw = req.query.branchId;
  return resolveBranchId(
    req,
    raw ? z.coerce.number().int().positive().parse(raw) : undefined
  );
}

loanRouter.get('/reloan/:customerId', async (req, res, next) => {
  try {
    const customerId = Number(req.params.customerId);
    const branchId = branchFromQuery(req);
    const data = await reloanService.getReloanContext(customerId, branchId);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

loanRouter.post('/reloan', async (req, res, next) => {
  try {
    const body = createLoanSchema.parse(req.body);
    const branchId = resolveBranchId(req, req.body.branchId);
    await runWithApproval(
      req,
      res,
      {
        action: 'loan.create',
        entity: 'loan',
        branchId,
        summary: `New loan ${body.invoiceNo} for ${inr(body.loanAmount)} (re-loan)`,
        amount: body.loanAmount,
        payload: { input: body, branchId },
        successStatus: 201,
      },
      (ctx) => reloanService.createReloan(body, branchId, ctx)
    );
  } catch (e) {
    next(e);
  }
});

loanRouter.get('/form-options', async (req, res, next) => {
  try {
    const commodityType = req.query.commodityType as 'gold' | 'silver' | undefined;
    const data = await commodityService.getFormOptions(commodityType);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

loanRouter.get('/calculate-interest', async (req, res, next) => {
  try {
    const query = calculateInterestQuerySchema.parse(req.query);
    const branchId = branchFromQuery(req);
    const data = await loanService.calculateInterest(
      query.loanAmount,
      query.commodityType,
      query.loanCustomerType,
      branchId
    );
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

/** Live valuation for the loan form: weights, value at today's rate, eligible amount, LTV. */
loanRouter.post('/valuation', async (req, res, next) => {
  try {
    const body = valuationSchema.parse(req.body);
    const branchId = resolveBranchId(req, req.body.branchId);
    sendSuccess(res, await loanService.valuateLoan(body, branchId));
  } catch (e) {
    next(e);
  }
});

loanRouter.get('/at-risk', async (req, res, next) => {
  try {
    sendSuccess(res, await loanService.listAtRiskLoans(branchFromQuery(req)));
  } catch (e) {
    next(e);
  }
});

loanRouter.post('/:id/items/:itemId/photo', upload.single('photo'), async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(422).json({ success: false, error: { code: 'NO_FILE', message: 'Photo file is required' } });
      return;
    }
    const data = await loanService.uploadLoanItemPhoto(
      Number(req.params.id),
      Number(req.params.itemId),
      branchFromQuery(req),
      req.file
    );
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

loanRouter.get('/check-invoice/:invoiceNo', async (req, res, next) => {
  try {
    const invoiceNo = Number(req.params.invoiceNo);
    const branchId = branchFromQuery(req);
    const { excludeLoanId } = checkInvoiceQuerySchema.parse(req.query);
    const data = await loanService.checkInvoice(invoiceNo, branchId, excludeLoanId);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

loanRouter.get('/', async (req, res, next) => {
  try {
    const query = listLoansQuerySchema.parse(req.query);
    const branchId = branchFromQuery(req);
    const data = await loanService.listLoans({ ...query, branchId });
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

/** Pledges list as an Excel file (same filters as the list, up to 5,000 rows). */
loanRouter.get('/export.xlsx', async (req, res, next) => {
  try {
    const query = listLoansQuerySchema.omit({ page: true, limit: true }).parse(req.query);
    const branchId = branchFromQuery(req);
    const buf = await loanService.exportLoansXlsx({ ...query, branchId });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="pledges-${query.due ?? (query.settlementStatus === 1 ? 'closed' : 'open')}.xlsx"`);
    res.send(buf);
  } catch (e) {
    next(e);
  }
});

loanRouter.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const branchId = branchFromQuery(req);
    const data = await loanService.getLoanById(id, branchId);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

loanRouter.post('/', async (req, res, next) => {
  try {
    const body = createLoanSchema.parse(req.body);
    const branchId = resolveBranchId(req, req.body.branchId);
    await runWithApproval(
      req,
      res,
      {
        action: 'loan.create',
        entity: 'loan',
        branchId,
        summary: `New loan ${body.invoiceNo} for ${inr(body.loanAmount)}`,
        amount: body.loanAmount,
        payload: { input: body, branchId },
        successStatus: 201,
      },
      (ctx) => loanService.createLoan(body, branchId, ctx)
    );
  } catch (e) {
    next(e);
  }
});

loanRouter.put('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = updateLoanSchema.parse(req.body);
    const branchId = resolveBranchId(req, req.body.branchId);
    const { securityPin: _pin, ...input } = body;
    await runWithApproval(
      req,
      res,
      {
        action: 'loan.update',
        entity: 'loan',
        entityId: id,
        branchId,
        summary: `Edit receipt ${body.invoiceNo} (${inr(body.loanAmount)})`,
        amount: body.loanAmount,
        payload: { loanId: id, input, branchId },
      },
      (ctx) => loanService.updateLoan(id, body, branchId, ctx)
    );
  } catch (e) {
    next(e);
  }
});

loanRouter.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = deleteLoanSchema.parse(req.body);
    const branchId = branchFromQuery(req);
    await runWithApproval(
      req,
      res,
      {
        action: 'loan.delete',
        entity: 'loan',
        entityId: id,
        branchId,
        summary: `Delete loan ${id}${body.reason ? `: ${body.reason}` : ''}`,
        payload: { loanId: id, branchId },
      },
      (ctx) => loanService.deleteLoan(id, body.securityPin, branchId, ctx)
    );
  } catch (e) {
    next(e);
  }
});
