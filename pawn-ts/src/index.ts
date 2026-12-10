import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { getDeploymentMode } from './lib/deployment.js';
import { loadLicenceStatus } from './lib/licence.js';
import { resetMasterSequences } from './lib/reset-sequences.js';
import { fileRouter } from './modules/files/file.routes.js';
import { whatsappWebhookRouter } from './modules/notifications/whatsapp-webhook.js';
import { apiRouter } from './routes/index.js';
import { internalRouter } from './modules/internal/internal.routes.js';
import { portalRouter } from './modules/portal/portal.routes.js';
import { errorHandler } from './middleware/errorHandler.js';
import { securityHeaders } from './middleware/securityHeaders.js';
import { corsOrigin, hostShopMiddleware } from './lib/shop-host.js';

const app = express();
const port = Number(process.env.PORT ?? 3002);
app.disable('x-powered-by');
app.use(securityHeaders);

// Behind a reverse proxy (nginx, Caddy, a load balancer): trust its X-Forwarded-* headers.
const trustProxy = process.env.TRUST_PROXY?.trim();
if (trustProxy) app.set('trust proxy', trustProxy === 'true' ? true : /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
app.use(cors({ origin: corsOrigin, credentials: true }));
// Shop from the host name when each shop has its own sub-domain (ERP_APP_URL with {slug}).
app.use(hostShopMiddleware);
// Keep the raw body: the WhatsApp webhook signature is computed over the exact bytes.
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

// Stored files are private: only signed, short-lived links work (no public folder).
app.use('/api/v1/files', fileRouter);

// Called by Meta (no login; signature-checked).
app.use('/api/v1/webhooks', whatsappWebhookRouter);

// Control plane (admin app) only; signed with CONTROL_PLANE_SECRET.
app.use('/api/v1/internal', internalRouter);

// Customer portal (its own login: WhatsApp OTP).
app.use('/api/v1/portal', portalRouter);

app.use('/api/v1', apiRouter);

app.use(errorHandler);

async function start() {
  const mode = getDeploymentMode();
  const licence = loadLicenceStatus(mode === 'onprem');
  console.log(`Deployment mode: ${mode}; licence: ${licence.state}`);
  if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_SECURITY_PIN) {
    console.warn('ADMIN_SECURITY_PIN is not set: actions that need the security PIN are blocked until it is.');
  }
  if (licence.state === 'invalid' || licence.state === 'expired') {
    console.warn('Licence problem:', licence.state === 'invalid' ? licence.reason : `expired ${licence.daysOver} day(s) ago`);
  }

  try {
    await resetMasterSequences();
  } catch (err) {
    console.warn('Could not initialize master data helpers:', err);
  }

  app.listen(port, () => {
    console.log(`Pawn ERP API listening on http://localhost:${port}`);
  });
}

void start();
