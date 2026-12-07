import { Router } from 'express';
import { z } from 'zod';
import type { AppUserRole } from '../../lib/rbac.js';
import { requirePermission, resolveBranchId } from '../../middleware/auth.js';
import { sendSuccess } from '../../shared/response.js';
import './approval-executors.js';
import { APPROVAL_TYPES, type ApprovalType } from './approval-rules.js';
import { decide, getRules, listRequests, pendingCount, updateRule } from './approval.service.js';

export const approvalRouter = Router();

const ROLES = ['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'APPRAISER', 'ACCOUNTANT', 'AUDITOR'] as const;

approvalRouter.get('/', async (req, res, next) => {
  try {
    const q = z
      .object({
        status: z.enum(['pending', 'approved', 'rejected', 'expired', 'failed']).optional(),
        page: z.coerce.number().int().positive().default(1),
        limit: z.coerce.number().int().positive().max(100).default(50),
        branchId: z.coerce.number().int().positive().optional(),
      })
      .parse(req.query);
    const branchId = q.branchId ? resolveBranchId(req, q.branchId) : undefined;
    sendSuccess(res, await listRequests({ ...q, branchId }));
  } catch (e) {
    next(e);
  }
});

approvalRouter.get('/count', async (req, res, next) => {
  try {
    sendSuccess(res, { pending: await pendingCount() });
  } catch (e) {
    next(e);
  }
});

approvalRouter.post('/:id/decide', requirePermission('approvals.decide'), async (req, res, next) => {
  try {
    const body = z
      .object({ decision: z.enum(['approve', 'reject']), comment: z.string().trim().max(500).optional() })
      .parse(req.body);
    const row = await decide(Number(req.params.id), { userId: req.user!.sub, role: req.user!.role as AppUserRole }, body);
    sendSuccess(res, { id: row.id, status: row.status, error: row.error, result: row.result });
  } catch (e) {
    next(e);
  }
});

approvalRouter.get('/rules', async (_req, res, next) => {
  try {
    sendSuccess(res, await getRules());
  } catch (e) {
    next(e);
  }
});

approvalRouter.put('/rules/:type', requirePermission('branches.write'), async (req, res, next) => {
  try {
    const type = z.enum(APPROVAL_TYPES as [ApprovalType, ...ApprovalType[]]).parse(req.params.type);
    const body = z
      .object({
        thresholdAmount: z.number().nonnegative().nullable().optional(),
        approverRoles: z.array(z.enum(ROLES)).min(1).optional(),
        enabled: z.boolean().optional(),
      })
      .parse(req.body);
    sendSuccess(res, await updateRule(type, body));
  } catch (e) {
    next(e);
  }
});
