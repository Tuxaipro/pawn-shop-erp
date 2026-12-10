import cors from 'cors';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { errorHandler } from './lib/error-handler.js';
import { signLinkToken } from './lib/auth.js';
import { env } from './lib/env.js';
import { adminAuthRouter } from './modules/admin-auth.routes.js';
import { adminRouter } from './modules/admin.routes.js';
import { erpRouter } from './modules/erp.routes.js';
import { publicRouter } from './modules/public.routes.js';
import { receiptRouter } from './modules/receipts.routes.js';
import { webhookRouter } from './modules/webhooks.routes.js';
import { requireAdmin } from './lib/auth.js';
import { sendSuccess } from './lib/response.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  // Basic security headers (nginx may add the same; kept here for direct access too).
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:5175,http://localhost:3010').split(',').map((s) => s.trim());
  app.use('/v1/admin', cors({ origin: origins }));
  app.use('/v1/public', cors({ origin: origins }));
  // Raw body kept for webhook and internal signatures.
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/v1/health', (_req, res) => sendSuccess(res, { status: 'ok' }));
  app.use('/v1/public', publicRouter);
  app.use('/v1/webhooks', webhookRouter);
  app.use('/v1/erp', erpRouter);
  app.use('/v1/receipts', receiptRouter);
  app.use('/v1/admin/auth', adminAuthRouter);
  app.get('/v1/admin/receipts/:id/pdf-link', requireAdmin, (req, res) => {
    // Absolute: the admin app may run on another address than this API.
    sendSuccess(res, { url: `${env.publicSiteUrl}/v1/receipts/${req.params.id}/pdf?t=${signLinkToken({ receiptId: Number(req.params.id) })}` });
  });
  app.use('/v1/admin', adminRouter);

  // The landing page and signup (static files). In production a web server can serve them instead.
  const landing = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../landing');
  // Pages have clean addresses (/signup, /signin); old .html links (already sent on WhatsApp) redirect.
  app.get(/^\/(index|signup|signin|mock-pay|pay-cashfree)\.html$/, (req, res) => {
    const page = req.path.slice(1, -'.html'.length);
    const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    res.redirect(301, `${page === 'index' ? '/' : `/${page}`}${query}`);
  });
  app.use(express.static(landing, { extensions: ['html'], index: 'index.html', redirect: false }));

  app.use(errorHandler);
  return app;
}
