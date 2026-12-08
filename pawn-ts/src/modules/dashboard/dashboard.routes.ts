import { Router } from 'express';
import { z } from 'zod';
import { resolveBranchId } from '../../middleware/auth.js';
import { sendSuccess } from '../../shared/response.js';
import * as dashboardService from './dashboard.service.js';
import { getEntitlements, hasFeature } from '../../lib/entitlements.js';
import { requireTenantId } from '../../lib/tenant-context.js';
import { AppError } from '../../shared/errors.js';
import { licenceReminders } from '../registers/registers.service.js';

export const dashboardRouter = Router();

dashboardRouter.get('/summary', async (req, res, next) => {
  try {
    const branchId = resolveBranchId(
      req,
      req.query.branchId ? z.coerce.number().int().positive().parse(req.query.branchId) : undefined
    );
    const includeAllBranches = req.user?.role === 'SUPER_ADMIN';
    const includeBranchRow =
      includeAllBranches || req.user?.role === 'BRANCH_MANAGER' || req.user?.role === 'ACCOUNTANT';
    const data = await dashboardService.getDashboardSummary(branchId, {
      includeAllBranches,
      includeBranchRow,
    });
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

function branchFrom(req: Parameters<typeof resolveBranchId>[0]) {
  return resolveBranchId(
    req,
    req.query.branchId ? z.coerce.number().int().positive().parse(req.query.branchId) : undefined
  );
}

/** Counter dashboard: cash drawer, today's numbers, vault & bank. */
dashboardRouter.get('/today', async (req, res, next) => {
  try {
    sendSuccess(res, await dashboardService.getCounterToday(branchFrom(req)));
  } catch (e) {
    next(e);
  }
});

/** "Needs attention today": tab counts and the first rows of one tab. */
dashboardRouter.get('/attention', async (req, res, next) => {
  try {
    const q = z
      .object({
        tab: z.enum(['due', 'overdue', 'auction', 'bank', 'followup']).default('due'),
        limit: z.coerce.number().int().min(1).max(50).default(5),
      })
      .parse(req.query);
    sendSuccess(res, await dashboardService.getAttention(branchFrom(req), q.tab, q.limit));
  } catch (e) {
    next(e);
  }
});

/** Queue WhatsApp reminders for one loan or a whole attention tab (needs the WhatsApp feature). */
dashboardRouter.post('/attention/remind', async (req, res, next) => {
  try {
    if (!['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER'].includes(req.user?.role ?? '')) {
      throw new AppError(403, 'FORBIDDEN', 'Not allowed');
    }
    const ent = await getEntitlements(requireTenantId());
    if (!hasFeature(ent, 'whatsapp')) throw new AppError(403, 'FEATURE_NOT_IN_PLAN', 'WhatsApp messages are not in your plan');
    const body = z
      .object({ tab: z.enum(['due', 'overdue', 'auction', 'followup']).optional(), loanId: z.number().int().positive().optional() })
      .refine((b) => b.tab || b.loanId, 'tab or loanId required')
      .parse(req.body ?? {});
    sendSuccess(res, await dashboardService.remindAttention(branchFrom(req), body));
  } catch (e) {
    next(e);
  }
});

/** Score every open pledge now (the worker also does this nightly). Owner and branch manager only. */
dashboardRouter.post('/risk-scores/refresh', async (req, res, next) => {
  try {
    if (!['SUPER_ADMIN', 'BRANCH_MANAGER'].includes(req.user?.role ?? '')) {
      throw new AppError(403, 'FORBIDDEN', 'Not allowed');
    }
    const { refreshRiskScores } = await import('../risk/risk.service.js');
    sendSuccess(res, await refreshRiskScores({ branchId: branchFrom(req) }));
  } catch (e) {
    next(e);
  }
});

/** Reports & charts page charts. */
dashboardRouter.get('/charts', async (req, res, next) => {
  try {
    sendSuccess(res, await dashboardService.getReportCharts(branchFrom(req)));
  } catch (e) {
    next(e);
  }
});

/** Pawnbroker licences that expire within 60 days. */
dashboardRouter.get('/licence-reminders', async (_req, res, next) => {
  try {
    sendSuccess(res, await licenceReminders());
  } catch (e) {
    next(e);
  }
});
