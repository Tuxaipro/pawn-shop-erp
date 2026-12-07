import { Router, type Request } from 'express';
import { cashfree, razorpay, verifyWebhookSignature } from '../billing/gateway.js';
import { handleGatewayEvent } from '../billing/billing.service.js';
import { sendError, sendSuccess } from '../lib/response.js';

/** Razorpay and Cashfree call these. Signature-checked and idempotent on the event id. */
export const webhookRouter = Router();

function headers(req: Request) {
  return Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]));
}

for (const gw of [razorpay, cashfree]) {
  webhookRouter.post(`/${gw.name}`, async (req, res) => {
    const raw = (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ?? '';
    const h = headers(req);
    try {
      if (!gw.verifyWebhook(raw, h) || !(await verifyWebhookSignature(gw.name as 'razorpay' | 'cashfree', raw, h))) {
        return sendError(res, 401, 'BAD_SIGNATURE', 'Signature does not match');
      }
      const ev = gw.parseWebhook(raw, h);
      const out = await handleGatewayEvent(gw.name, ev);
      sendSuccess(res, out);
    } catch (e) {
      console.error(`[webhook ${gw.name}]`, e);
      // 500 makes the gateway retry later.
      sendError(res, 500, 'WEBHOOK_ERROR', 'Could not process');
    }
  });
}
