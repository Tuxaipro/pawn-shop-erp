import { Router } from 'express';
import { z } from 'zod';
import { assertBranchInTenant, requirePermission } from '../../middleware/auth.js';
import { listOpeningEquity, setOpeningEquity } from './opening-equity.service.js';
import { sendSuccess } from '../../shared/response.js';
import {
  MIN_DASHBOARD_REFRESH_SECONDS,
  MIN_SESSION_TIMEOUT_MINUTES,
  MAX_SESSION_TIMEOUT_MINUTES,
  updateOrganizationSettings,
  getOrganizationSettings,
  getLendingSettings,
  updateLendingSettings,
  updateWhatsappSettings,
} from './organization.service.js';
import { getDeploymentMode } from '../../lib/deployment.js';
import { AppError } from '../../shared/errors.js';

export const settingsRouter = Router();

const lendingSchema = z.object({
  ltvTiers: z
    .array(
      z.object({
        upTo: z.number().positive().nullable(),
        percent: z.number().positive().max(100),
      })
    )
    .min(1)
    .max(10)
    .refine((t) => t.some((x) => x.upTo === null), 'The last tier must have no upper limit')
    .optional(),
  blockLoansWithoutRate: z.boolean().optional(),
  atRiskLtvPercent: z.number().positive().max(200).optional(),
});

const whatsappSchema = z.object({
  mode: z.enum(['shared', 'own']).optional(),
  phoneNumberId: z.string().trim().max(64).regex(/^\d*$/, 'Digits only').optional(),
  businessAccountId: z.string().trim().max(64).regex(/^\d*$/, 'Digits only').optional(),
  accessToken: z.string().trim().max(1000).optional(),
  appSecret: z.string().trim().max(200).optional(),
});

const modulesSchema = z.object({
  bankLoans: z.boolean().optional(),
  auctions: z.boolean().optional(),
  investments: z.boolean().optional(),
  gl: z.boolean().optional(),
  notifications: z.boolean().optional(),
});

const organizationSchema = z.object({
  companyName: z.string().min(1).max(100).optional(),
  proprietor: z.string().max(100).optional(),
  dashboardRefreshSeconds: z
    .number()
    .int()
    .min(MIN_DASHBOARD_REFRESH_SECONDS)
    .max(3600)
    .optional(),
  sessionTimeoutMinutes: z
    .number()
    .int()
    .min(MIN_SESSION_TIMEOUT_MINUTES)
    .max(MAX_SESSION_TIMEOUT_MINUTES)
    .optional(),
  modules: modulesSchema.optional(),
});

// ~1.5 MB of base64 data URL — comfortably fits a small shop logo.
const MAX_LOGO_LENGTH = 1_500_000;
const logoSchema = z
  .string()
  .max(MAX_LOGO_LENGTH)
  .refine((v) => v === '' || /^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/.test(v), {
    message: 'Logo must be a base64-encoded image',
  })
  .optional();

const profileSchema = z.object({
  companyName: z.string().min(1).max(100),
  proprietor: z.string().max(100).optional(),
  logoUrl: logoSchema,
});

const preferencesSchema = z.object({
  dashboardRefreshSeconds: z
    .number()
    .int()
    .min(MIN_DASHBOARD_REFRESH_SECONDS)
    .max(3600)
    .optional(),
  sessionTimeoutMinutes: z
    .number()
    .int()
    .min(MIN_SESSION_TIMEOUT_MINUTES)
    .max(MAX_SESSION_TIMEOUT_MINUTES)
    .optional(),
  qrCodesEnabled: z.boolean().optional(),
  cashLimit: z.number().nonnegative().optional(),
  receiptLanguage: z.enum(['en', 'ta', 'ml', 'kn', 'te', 'hi']).optional(),
  supportedLanguages: z.array(z.enum(['en', 'ta', 'ml', 'kn', 'te', 'hi'])).max(6).optional(),
  modules: modulesSchema.optional(),
});

settingsRouter.get('/organization', async (_req, res, next) => {
  try {
    const data = await getOrganizationSettings();
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

settingsRouter.put('/organization', requirePermission('branches.write'), async (req, res, next) => {
  try {
    const body = profileSchema.parse(req.body);
    const data = await updateOrganizationSettings(body);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

settingsRouter.get('/lending', async (_req, res, next) => {
  try {
    sendSuccess(res, await getLendingSettings());
  } catch (e) {
    next(e);
  }
});

settingsRouter.put('/lending', requirePermission('branches.write'), async (req, res, next) => {
  try {
    sendSuccess(res, await updateLendingSettings(lendingSchema.parse(req.body)));
  } catch (e) {
    next(e);
  }
});

settingsRouter.put('/whatsapp', requirePermission('branches.write'), async (req, res, next) => {
  try {
    const body = whatsappSchema.parse(req.body);
    if (getDeploymentMode() === 'onprem' && body.mode === 'shared') {
      throw new AppError(422, 'VALIDATION_ERROR', 'On-premise installs send from the shop\'s own number');
    }
    sendSuccess(res, await updateWhatsappSettings(body));
  } catch (e) {
    next(e);
  }
});

settingsRouter.put('/preferences', requirePermission('branches.write'), async (req, res, next) => {
  try {
    const body = preferencesSchema.parse(req.body);
    const data = await updateOrganizationSettings(body);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

settingsRouter.put('/organization/all', requirePermission('branches.write'), async (req, res, next) => {
  try {
    const body = organizationSchema.parse(req.body);
    const data = await updateOrganizationSettings(body);
    sendSuccess(res, data);
  } catch (e) {
    next(e);
  }
});

const openingEquitySchema = z.object({
  asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  openingCapital: z.number().min(-1e12).max(1e12),
  retainedEarnings: z.number().min(-1e12).max(1e12),
  notes: z.string().trim().max(500).optional(),
});

/** Opening capital and earlier years' profit per branch (used by the balance sheet). */
settingsRouter.get('/opening-equity', requirePermission('reports.read'), async (_req, res, next) => {
  try {
    sendSuccess(res, await listOpeningEquity());
  } catch (e) {
    next(e);
  }
});

/** Only the owner sets the opening figures. */
settingsRouter.put('/opening-equity/:branchId', async (req, res, next) => {
  try {
    if (req.user?.role !== 'SUPER_ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only the owner can set opening capital');
    const branchId = z.coerce.number().int().positive().parse(req.params.branchId);
    assertBranchInTenant(req, branchId);
    const body = openingEquitySchema.parse(req.body);
    sendSuccess(res, await setOpeningEquity(branchId, body, req.user.sub));
  } catch (e) {
    next(e);
  }
});
