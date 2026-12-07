import { Router } from 'express';
import { z } from 'zod';
import { assertBranchInTenant, requirePermission, resolveBranchId } from '../../middleware/auth.js';
import { todayInIndia } from '../../lib/loan-dates.js';
import { sendSuccess } from '../../shared/response.js';
import * as rateService from './rate.service.js';

export const rateRouter = Router();

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optionalBranch = (raw: unknown) =>
  raw == null || raw === '' ? undefined : z.coerce.number().int().positive().parse(raw);

rateRouter.get('/today', async (req, res, next) => {
  try {
    const branchId = resolveBranchId(req, optionalBranch(req.query.branchId));
    sendSuccess(res, await rateService.getTodayStatus(branchId));
  } catch (e) {
    next(e);
  }
});

rateRouter.get('/', async (req, res, next) => {
  try {
    const q = z
      .object({ date: dateStr.optional(), from: dateStr.optional(), to: dateStr.optional() })
      .parse(req.query);
    const branchId = resolveBranchId(req, optionalBranch(req.query.branchId));
    if (q.from || q.to) {
      const to = q.to ?? todayInIndia();
      const from = q.from ?? to;
      sendSuccess(res, await rateService.listRateHistory({ branchId, from, to }));
      return;
    }
    sendSuccess(res, await rateService.getRatesForDate(branchId, q.date ?? todayInIndia()));
  } catch (e) {
    next(e);
  }
});

const setRatesSchema = z.object({
  effectiveDate: dateStr.optional(),
  /** Omit or null for a shop-wide rate; a branch id for that branch only. */
  branchId: z.coerce.number().int().positive().nullable().optional(),
  rates: z
    .array(
      z.object({
        purityId: z.coerce.number().int().positive(),
        ratePerGram: z.coerce.number().positive().max(1_000_000),
      })
    )
    .min(1),
});

rateRouter.post('/', requirePermission('rates.write'), async (req, res, next) => {
  try {
    const body = setRatesSchema.parse(req.body);
    assertBranchInTenant(req, body.branchId ?? null);
    const data = await rateService.setRates({
      effectiveDate: body.effectiveDate ?? todayInIndia(),
      branchId: body.branchId ?? null,
      rates: body.rates,
      userId: req.user?.sub,
    });
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});
