import { Router } from 'express';
import { z } from 'zod';
import { controlPlaneConfigured, callControlPlane } from '../../lib/control-plane.js';
import { getDeploymentMode, isOnPrem } from '../../lib/deployment.js';
import { getEntitlements } from '../../lib/entitlements.js';
import { getLicenceStatus } from '../../lib/licence.js';
import { basePrisma } from '../../lib/prisma.js';
import { requirePermission } from '../../middleware/auth.js';
import { AppError } from '../../shared/errors.js';
import { sendSuccess } from '../../shared/response.js';

export const entitlementRouter = Router();

/** Plan, limits and features for the menu (every signed-in user). */
entitlementRouter.get('/', async (req, res, next) => {
  try {
    const e = await getEntitlements(req.tenant!.id);
    sendSuccess(res, { ...e, mode: getDeploymentMode(), readOnly: !!req.tenant!.readOnly || e.status === 'read_only', support: req.user!.support ?? null });
  } catch (err) {
    next(err);
  }
});

/** Owner's Subscription & billing page: data lives in the control plane. */
export const subscriptionRouter = Router();
subscriptionRouter.use(requirePermission('users.write'));

async function slug(tenantId: number) {
  const t = await basePrisma.tenant.findUnique({ where: { id: tenantId }, select: { slug: true } });
  if (!t) throw new AppError(404, 'NOT_FOUND', 'Shop not found');
  return t.slug;
}

subscriptionRouter.get('/', async (req, res, next) => {
  try {
    if (isOnPrem()) {
      const l = getLicenceStatus();
      return sendSuccess(res, { mode: 'licence', licence: l && 'payload' in l ? { ...l.payload, state: l.state } : { state: l?.state ?? 'unknown' } });
    }
    if (!controlPlaneConfigured()) return sendSuccess(res, { mode: 'not_connected' });
    const data = await callControlPlane<unknown>('GET', `/v1/erp/tenants/${await slug(req.tenant!.id)}/billing`);
    sendSuccess(res, { mode: 'saas', ...(data as object) });
  } catch (e) {
    next(e);
  }
});

subscriptionRouter.post('/pay-now', async (req, res, next) => {
  try {
    sendSuccess(res, await callControlPlane('POST', `/v1/erp/tenants/${await slug(req.tenant!.id)}/pay-link`, {}));
  } catch (e) {
    next(e);
  }
});

subscriptionRouter.post('/change', async (req, res, next) => {
  try {
    const body = z
      .object({
        planCode: z.string().max(40).optional(),
        cycle: z.enum(['monthly', 'yearly']).optional(),
        branches: z.number().int().positive().max(100).optional(),
      })
      .parse(req.body);
    sendSuccess(res, await callControlPlane('POST', `/v1/erp/tenants/${await slug(req.tenant!.id)}/change`, body));
  } catch (e) {
    next(e);
  }
});

subscriptionRouter.post('/mandate', async (req, res, next) => {
  try {
    sendSuccess(res, await callControlPlane('POST', `/v1/erp/tenants/${await slug(req.tenant!.id)}/mandate`, {}));
  } catch (e) {
    next(e);
  }
});

subscriptionRouter.get('/receipts/:id/pdf-link', async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    sendSuccess(res, await callControlPlane('GET', `/v1/erp/tenants/${await slug(req.tenant!.id)}/receipts/${id}/link`));
  } catch (e) {
    next(e);
  }
});
