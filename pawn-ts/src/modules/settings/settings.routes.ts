import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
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
  updateEmailSettings,
} from './organization.service.js';
import { getDeploymentMode } from '../../lib/deployment.js';
import { AppError } from '../../shared/errors.js';
import { testEmail } from '../notifications/notification.service.js';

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

const emailSchema = z.object({
  enabled: z.boolean().optional(),
  mode: z.enum(['shared', 'own']).optional(),
  from: z.union([z.literal(''), z.string().trim().email().max(200)]).optional(),
  smtpHost: z.string().trim().max(200).regex(/^[a-zA-Z0-9.-]*$/, 'Host name only').optional(),
  // Mail submission ports only (the server should not be pointed at other services).
  smtpPort: z.union([z.literal(25), z.literal(465), z.literal(587), z.literal(2525)]).optional(),
  smtpUser: z.string().trim().max(200).optional(),
  smtpPassword: z.string().max(500).optional(),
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

settingsRouter.put('/email', requirePermission('branches.write'), async (req, res, next) => {
  try {
    const body = emailSchema.parse(req.body);
    // Hosted (SaaS): the mail server must be a public host name, not an address inside our network.
    if (body.smtpHost && getDeploymentMode() !== 'onprem' && isInternalHost(body.smtpHost)) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Enter your mail provider\'s host name (for example smtp.gmail.com)');
    }
    sendSuccess(res, await updateEmailSettings(body));
  } catch (e) {
    next(e);
  }
});

settingsRouter.post('/email/test', requirePermission('branches.write'), async (req, res, next) => {
  try {
    const { to } = z.object({ to: z.string().trim().max(200) }).parse(req.body);
    sendSuccess(res, await testEmail(to));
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

function isInternalHost(host: string) {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true; // IP addresses: use the provider's name
  if (!h.includes('.')) return true;
  return h === 'localhost' || /\.(localhost|local|internal|lan|intranet|home|corp)$/.test(h);
}
