import { Router, type NextFunction, type Request, type Response } from 'express';
import { branchForRequest, entitiesForRequest } from './entities.js';
import { publishChange, subscribe, visibleTo } from './event-bus.js';
import { startPgBridge } from './pg-bridge.js';
import { openSse } from './sse.js';
import { acquireStream, STAFF_STREAMS_PER_USER } from './stream-limits.js';
import { PLAN_ENTITY } from './job-events.js';
import { invalidateEntitlements } from '../../lib/entitlements.js';
import { invalidateTenantStatus } from '../../lib/tenant-cache.js';

/**
 * Live updates (Server-Sent Events). Mounted on the protected API, after `authenticate`:
 *   GET /api/v1/events  — stream of {type:'changed', entities, branchId} for the user's shop.
 * The browser reads it with fetch() so the normal Authorization header is sent
 * (EventSource cannot send headers).
 * The same router also announces every successful write (see entities.ts).
 */
export const eventsRouter = Router();

// The worker pulled a changed plan: drop this process's cached plan and shop status now
// (instead of after the cache's minute), so feature checks and read-only mode follow at once.
subscribe((event) => {
  if (!event.entities.includes(PLAN_ENTITY)) return;
  invalidateEntitlements(event.tenantId);
  invalidateTenantStatus(event.tenantId);
});

eventsRouter.get('/events', (req: Request, res: Response) => {
  startPgBridge();
  const user = req.user!;
  const tenantId = req.tenant!.id;
  const userBranchId = user.branchId ?? null;

  const release = acquireStream(`staff:${tenantId}:${user.sub}`, STAFF_STREAMS_PER_USER);
  if (!release) {
    res.status(429).json({ success: false, error: { code: 'TOO_MANY_STREAMS', message: 'Too many live-update connections' } });
    return;
  }
  let unsubscribe = () => {};
  const send = openSse(req, res, (user as { exp?: number }).exp, () => {
    unsubscribe();
    release();
  });
  send({ type: 'ready' });
  unsubscribe = subscribe((event) => {
    if (!visibleTo(event, tenantId, userBranchId)) return;
    send({ type: 'changed', entities: event.entities, branchId: event.branchId });
  });
});

/** After a successful write, tell the shop's open streams what changed. */
eventsRouter.use((req: Request, res: Response, next: NextFunction) => {
  const entities = entitiesForRequest(req.method, req.originalUrl ?? req.url);
  if (!entities.length) return next();
  res.on('finish', () => {
    if (res.statusCode >= 400 || !req.tenant) return;
    startPgBridge();
    publishChange({
      tenantId: req.tenant.id,
      branchId: branchForRequest(req.user?.branchId, req.query, req.body),
      entities,
    });
  });
  next();
});
