import { Router } from 'express';
import { z } from 'zod';
import { requirePermission, resolveBranchId } from '../../middleware/auth.js';
import { handle } from '../../shared/handler.js';
import { approvalCtx, runWithApproval } from '../approvals/with-approval.js';
import * as vault from './vault.service.js';

export const vaultRouter = Router();

const branchQ = z.object({ branchId: z.coerce.number().int().positive().optional() });
const branchOf = (req: Parameters<typeof resolveBranchId>[0], raw?: unknown) =>
  resolveBranchId(req, branchQ.parse({ branchId: raw ?? req.query.branchId }).branchId);
const idParam = (v: unknown) => z.coerce.number().int().positive().parse(v);

vaultRouter.get('/settings', handle(() => vault.getVaultSettings()));
vaultRouter.put(
  '/settings',
  requirePermission('branches.write'),
  handle((req) =>
    vault.updateVaultSettings(z.object({ mode: z.enum(['simple', 'full']).optional(), scanToRelease: z.boolean().optional() }).parse(req.body))
  )
);

vaultRouter.get('/summary', handle((req) => vault.summary(branchOf(req))));

vaultRouter.get(
  '/packets',
  handle((req) => {
    const q = z
      .object({
        status: z.enum(['in_vault', 'at_bank', 'release_pending', 'released', 'auction_hold', 'auctioned']).optional(),
        q: z.string().max(60).optional(),
        page: z.coerce.number().int().positive().default(1),
        limit: z.coerce.number().int().positive().max(100).default(25),
      })
      .parse(req.query);
    return vault.listPackets({ ...q, branchId: branchOf(req) });
  })
);

/** Scan or typed code / receipt number. */
vaultRouter.get('/lookup', handle((req) => vault.lookup(z.string().trim().min(1).max(200).parse(req.query.code), branchOf(req))));

vaultRouter.put(
  '/packets/:code',
  requirePermission('vault.write'),
  handle((req) => {
    const body = z
      .object({
        branchId: z.number().int().positive().optional(),
        lockerNo: z.string().trim().max(60).nullable().optional(),
        sealNo: z.string().trim().max(40).nullable().optional(),
        sealedWeight: z.number().nonnegative().max(100000).nullable().optional(),
      })
      .parse(req.body);
    return vault.updatePacket(String(req.params.code), branchOf(req, body.branchId), body, req.user!.sub);
  })
);

vaultRouter.post(
  '/labels',
  handle((req) => {
    const body = z
      .object({
        branchId: z.number().int().positive().optional(),
        loanIds: z.array(z.number().int().positive()).max(500).optional(),
        codes: z.array(z.string().max(40)).max(500).optional(),
        unprintedSince: z.string().max(30).optional(),
      })
      .parse(req.body);
    return vault.labels(branchOf(req, body.branchId), body);
  })
);

vaultRouter.get('/releases', handle((req) => vault.pendingReleases(branchOf(req))));

vaultRouter.post('/release', requirePermission('vault.write'), async (req, res, next) => {
  try {
    const body = z
      .object({
        branchId: z.number().int().positive().optional(),
        scan: z.string().trim().min(1).max(200),
        loanId: z.number().int().positive().optional(),
        idChecked: z.boolean(),
      })
      .parse(req.body);
    const branchId = branchOf(req, body.branchId);
    const packet = await vault.lookup(body.scan, branchId);
    await runWithApproval(
      req,
      res,
      {
        action: 'vault.release',
        entity: 'vault_packet',
        entityId: packet.code,
        branchId,
        summary: `Release packet ${packet.code} · receipt ${packet.receiptNo} · ${packet.customerName}`,
        payload: { input: { ...body, scan: packet.code, branchId } },
      },
      (ctx) => vault.release({ ...body, scan: packet.code, branchId }, ctx)
    );
  } catch (e) {
    next(e);
  }
});

vaultRouter.get('/checks', handle((req) => vault.listChecks(branchOf(req))));
vaultRouter.post(
  '/checks',
  requirePermission('vault.write'),
  handle((req) => vault.startCheck(branchOf(req, (req.body as { branchId?: number })?.branchId), req.user!.sub))
);
vaultRouter.get('/checks/:id', handle((req) => vault.getCheck(idParam(req.params.id), branchOf(req))));
vaultRouter.post(
  '/checks/:id/scan',
  requirePermission('vault.write'),
  handle((req) => {
    const body = z
      .object({ branchId: z.number().int().positive().optional(), scan: z.string().trim().min(1).max(200), lockerNo: z.string().trim().max(60).nullable().optional() })
      .parse(req.body);
    return vault.scanInCheck(idParam(req.params.id), branchOf(req, body.branchId), body);
  })
);
vaultRouter.post(
  '/checks/:id/finish',
  requirePermission('vault.write'),
  handle((req) => vault.finishCheck(idParam(req.params.id), branchOf(req, (req.body as { branchId?: number })?.branchId), approvalCtx(req).actor.userId))
);
