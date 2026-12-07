import { Router } from 'express';
import { z } from 'zod';
import { requirePermission, resolveBranchId } from '../../middleware/auth.js';
import { handle } from '../../shared/handler.js';
import * as registers from './registers.service.js';

export const registersRouter = Router();
registersRouter.use(requirePermission('reports.read'));

const q = z.object({
  branchId: z.coerce.number().int().positive().optional(),
  state: z.enum(['TN', 'KL', 'KA', 'AP']).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const code = z.enum(['pledge_register', 'notice_of_sale', 'account_of_sale']);

registersRouter.get(
  '/',
  handle((req) => {
    const p = q.parse(req.query);
    return registers.overview(resolveBranchId(req, p.branchId), p.state);
  })
);

registersRouter.get('/licence-reminders', handle(() => registers.licenceReminders()));

registersRouter.get(
  '/:code',
  handle(async (req) => {
    const p = q.parse(req.query);
    const branchId = resolveBranchId(req, p.branchId);
    const state = p.state ?? ((await registers.overview(branchId)).state);
    return registers.registerRows(branchId, state, code.parse(req.params.code), p.from, p.to);
  })
);

registersRouter.get('/:code/xlsx', async (req, res, next) => {
  try {
    const p = q.parse(req.query);
    const branchId = resolveBranchId(req, p.branchId);
    const state = p.state ?? ((await registers.overview(branchId)).state);
    const c = code.parse(req.params.code);
    const buf = await registers.registerXlsx(branchId, state, c, p.from, p.to);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${c}-${state}-${p.from ?? 'today'}.xlsx"`);
    res.send(buf);
  } catch (e) {
    next(e);
  }
});
