import { Router } from 'express';
import { getDeploymentMode } from '../lib/deployment.js';
import { getLicenceStatus } from '../lib/licence.js';
import { authenticate } from '../middleware/auth.js';
import { auditMiddleware } from '../middleware/audit.js';
import { accountsRouter } from '../modules/accounts/accounts.routes.js';
import { auditRouter } from '../modules/audit/audit.routes.js';
import { approvalRouter } from '../modules/approvals/approval.routes.js';
import { importRouter } from '../modules/imports/import.routes.js';
import { auctionRouter } from '../modules/auctions/auction.routes.js';
import { authRouter } from '../modules/auth/auth.routes.js';
import { branchRouter } from '../modules/branches/branch.routes.js';
import { commodityRouter } from '../modules/commodities/commodity.routes.js';
import { customerRouter } from '../modules/customers/customer.routes.js';
import { dashboardRouter } from '../modules/dashboard/dashboard.routes.js';
import { glRouter } from '../modules/gl/gl.routes.js';
import { interestRouter } from '../modules/interest/interest.routes.js';
import { inventoryRouter } from '../modules/inventory/inventory.routes.js';
import { investmentRouter } from '../modules/investments/investment.routes.js';
import { loanRouter } from '../modules/loans/loan.routes.js';
import { masterRouter } from '../modules/masters/master.routes.js';
import { notificationRouter } from '../modules/notifications/notification.routes.js';
import { payAdvanceRouter } from '../modules/pay-advances/pay-advance.routes.js';
import { vendorRouter } from '../modules/vendors/vendor.routes.js';
import { rateRouter } from '../modules/rates/rate.routes.js';
import { renewalRouter } from '../modules/renewals/renewal.routes.js';
import { reportsRouter } from '../modules/reports/reports.routes.js';
import { repledgeRouter } from '../modules/repledges/repledge.routes.js';
import { settingsRouter } from '../modules/settings/settings.routes.js';
import { entitlementRouter, subscriptionRouter } from '../modules/subscription/subscription.routes.js';
import { upiRouter } from '../modules/upi/upi.routes.js';
import { vaultRouter } from '../modules/vault/vault.routes.js';
import { gstRouter } from '../modules/gst/gst.routes.js';
import { registersRouter } from '../modules/registers/registers.routes.js';
import { blockWhenReadOnly, requireFeature } from '../lib/entitlements.js';
import { eventsRouter } from '../modules/events/events.routes.js';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  const licence = getLicenceStatus();
  res.json({
    success: true,
    data: { status: 'ok', version: '2.0.0', mode: getDeploymentMode(), licence: licence?.state ?? 'unknown' },
  });
});

apiRouter.use('/auth', authRouter);

const protectedApi = Router();
protectedApi.use(authenticate);
protectedApi.use(auditMiddleware);
// Live updates: GET /events stream, and announces each successful write.
protectedApi.use(eventsRouter);

protectedApi.use('/dashboard', dashboardRouter);
protectedApi.use('/branches', branchRouter);
protectedApi.use('/settings', settingsRouter);
protectedApi.use('/audit-logs', auditRouter);
protectedApi.use('/customers', customerRouter);
protectedApi.use('/commodities', commodityRouter);
protectedApi.use('/masters', masterRouter);
// Read-only shops (subscription overdue) may not lend more; payments and closures still work.
protectedApi.post(['/loans', '/loans/reloan'], blockWhenReadOnly);
protectedApi.post('/renewals/:loanId/renew', blockWhenReadOnly);
protectedApi.use('/loans', loanRouter);
protectedApi.use('/rates', rateRouter);
protectedApi.use('/interest', interestRouter);
protectedApi.use('/renewals', renewalRouter);
protectedApi.use('/repledges', requireFeature('repledge'), repledgeRouter);
protectedApi.use('/auctions', requireFeature('auctions'), auctionRouter);
protectedApi.use('/inventory', inventoryRouter);
protectedApi.use('/accounts', accountsRouter);
protectedApi.use('/reports', reportsRouter);
protectedApi.use('/investments', requireFeature('investments'), investmentRouter);
protectedApi.use('/pay-advances', payAdvanceRouter);
protectedApi.use('/vendors', vendorRouter);
protectedApi.use('/gl', requireFeature('gl'), glRouter);
protectedApi.use('/notifications', requireFeature('whatsapp'), notificationRouter);
protectedApi.use('/approvals', approvalRouter);
protectedApi.use('/imports', importRouter);
protectedApi.use('/upi', requireFeature('upi'), upiRouter);
protectedApi.use('/vault', requireFeature('vault'), vaultRouter);
protectedApi.use('/gst', requireFeature('gst'), gstRouter);
protectedApi.use('/registers', requireFeature('registers'), registersRouter);
protectedApi.use('/entitlements', entitlementRouter);
protectedApi.use('/subscription', subscriptionRouter);

apiRouter.use(protectedApi);
