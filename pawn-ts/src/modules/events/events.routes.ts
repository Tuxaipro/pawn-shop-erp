import { Router, type NextFunction, type Request, type Response } from 'express';
import { branchForRequest, entitiesForRequest } from './entities.js';
import { publishChange, subscribe, visibleTo } from './event-bus.js';
import { startPgBridge } from './pg-bridge.js';

/**
 * Live updates (Server-Sent Events). Mounted on the protected API, after `authenticate`:
 *   GET /api/v1/events  — stream of {type:'changed', entities, branchId} for the user's shop.
 * The browser reads it with fetch() so the normal Authorization header is sent
 * (EventSource cannot send headers).
 * The same router also announces every successful write (see entities.ts).
 */
export const eventsRouter = Router();

const HEARTBEAT_MS = 25_000;

eventsRouter.get('/events', (req: Request, res: Response) => {
  startPgBridge();
  const user = req.user!;
  const tenantId = req.tenant!.id;
  const userBranchId = user.branchId ?? null;

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  // no-transform: proxies and compression must not buffer or gzip the stream.
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // nginx: do not buffer
  res.flushHeaders();
  req.socket.setTimeout(0);
  req.socket.setNoDelay(true);

  const send = (chunk: string) => {
    if (!res.writableEnded) res.write(chunk);
  };
  send(`retry: 5000\n\n`);
  send(`data: ${JSON.stringify({ type: 'ready' })}\n\n`);

  const unsubscribe = subscribe((event) => {
    if (!visibleTo(event, tenantId, userBranchId)) return;
    send(`data: ${JSON.stringify({ type: 'changed', entities: event.entities, branchId: event.branchId })}\n\n`);
  });
  const heartbeat = setInterval(() => send(`: ping\n\n`), HEARTBEAT_MS);

  // Close when the token expires; the app reconnects with its new token (or signs out).
  const exp = (user as { exp?: number }).exp;
  const expiry = exp ? setTimeout(() => res.end(), Math.min(Math.max(0, exp * 1000 - Date.now()), 2 ** 31 - 1)) : null;

  const cleanup = () => {
    clearInterval(heartbeat);
    if (expiry) clearTimeout(expiry);
    unsubscribe();
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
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
