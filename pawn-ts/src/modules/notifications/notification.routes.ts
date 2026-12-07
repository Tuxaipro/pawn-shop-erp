import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { requirePermission, resolveBranchId } from '../../middleware/auth.js';
import { AppError } from '../../shared/errors.js';
import { sendSuccess } from '../../shared/response.js';
import {
  ensureDefaultTemplates,
  listNotifications,
  monthlyCounts,
  processPendingNotifications,
  retryNotification,
  testSendTemplate,
} from './notification.service.js';

export const notificationRouter = Router();

notificationRouter.get('/', async (req, res, next) => {
  try {
    const q = z
      .object({
        status: z.enum(['pending', 'sent', 'delivered', 'read', 'failed', 'skipped']).optional(),
        page: z.coerce.number().int().positive().default(1),
        limit: z.coerce.number().int().positive().max(100).default(50),
        branchId: z.coerce.number().int().positive().optional(),
      })
      .parse(req.query);
    const branchId = q.branchId ? resolveBranchId(req, q.branchId) : undefined;
    sendSuccess(res, await listNotifications({ ...q, branchId }));
  } catch (e) {
    next(e);
  }
});

notificationRouter.get('/stats', async (req, res, next) => {
  try {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : undefined;
    sendSuccess(res, await monthlyCounts(month));
  } catch (e) {
    next(e);
  }
});

notificationRouter.get('/templates', async (_req, res, next) => {
  try {
    await ensureDefaultTemplates();
    const rows = await prisma.notificationTemplate.findMany({ orderBy: { key: 'asc' } });
    sendSuccess(
      res,
      rows.map((t) => ({
        id: t.id,
        key: t.key,
        channel: t.channel,
        bodyEn: t.bodyEn,
        bodyTa: t.bodyTa,
        waTemplateName: t.waTemplateName,
        waCategory: t.waCategory,
        paramOrder: t.paramOrder,
        waStatus: t.waStatus,
      }))
    );
  } catch (e) {
    next(e);
  }
});

const templateUpdateSchema = z.object({
  waTemplateName: z.string().trim().regex(/^[a-z0-9_]{1,200}$/, 'Lowercase letters, digits and _ only').optional(),
  waStatus: z.enum(['draft', 'submitted', 'approved', 'rejected']).optional(),
  bodyEn: z.string().trim().min(1).max(1024).optional(),
  bodyTa: z.string().trim().min(1).max(1024).optional(),
  paramOrder: z.array(z.string().regex(/^\w+$/)).max(10).optional(),
});

notificationRouter.put('/templates/:key', requirePermission('branches.write'), async (req, res, next) => {
  try {
    const body = templateUpdateSchema.parse(req.body);
    const row = await prisma.notificationTemplate.findFirst({ where: { key: String(req.params.key) } });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Template not found');
    const updated = await prisma.notificationTemplate.update({ where: { id: row.id }, data: body });
    sendSuccess(res, { key: updated.key, waStatus: updated.waStatus, waTemplateName: updated.waTemplateName });
  } catch (e) {
    next(e);
  }
});

notificationRouter.post('/templates/:key/test', requirePermission('notifications.write'), async (req, res, next) => {
  try {
    const { to } = z.object({ to: z.string().trim().min(10).max(20) }).parse(req.body);
    sendSuccess(res, await testSendTemplate(String(req.params.key), to));
  } catch (e) {
    next(e);
  }
});

notificationRouter.post('/:id/retry', requirePermission('notifications.write'), async (req, res, next) => {
  try {
    sendSuccess(res, await retryNotification(Number(req.params.id)));
  } catch (e) {
    next(e);
  }
});

/** Send due messages now (the worker also does this every minute). */
notificationRouter.post('/process', requirePermission('notifications.write'), async (_req, res, next) => {
  try {
    sendSuccess(res, await processPendingNotifications());
  } catch (e) {
    next(e);
  }
});
