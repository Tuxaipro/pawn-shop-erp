import type { Request, Response } from 'express';
import type { AppUserRole } from '../../lib/rbac.js';
import { sendSuccess } from '../../shared/response.js';
import { ApprovalRequiredError, createRequest } from './approval.service.js';
import type { ApprovalCtx } from './approval-rules.js';

/** Remove every securityPin key, at any depth. */
export function withoutPins(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutPins);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([k]) => k !== 'securityPin')
        .map(([k, x]) => [k, withoutPins(x)])
    );
  }
  return v;
}

export function approvalCtx(req: Request): ApprovalCtx {
  return { actor: { userId: req.user!.sub, role: req.user!.role as AppUserRole } };
}

/**
 * Runs a sensitive action. If a maker-checker rule applies, nothing is changed: an approval
 * request is stored with `payload` (enough to replay the action) and the response is
 * 202 { approvalRequired: true, approvalRequestId }.
 */
export async function runWithApproval<T>(
  req: Request,
  res: Response,
  spec: {
    action: string;
    entity: string;
    entityId?: string | number | null;
    branchId?: number | null;
    summary: string;
    amount?: number | null;
    payload: Record<string, unknown>;
    successStatus?: number;
  },
  run: (ctx: ApprovalCtx) => Promise<T>
) {
  const ctx = approvalCtx(req);
  try {
    const data = await run(ctx);
    sendSuccess(res, data, spec.successStatus ?? 200);
  } catch (e) {
    if (!(e instanceof ApprovalRequiredError)) throw e;
    // Never keep the security PIN in a stored request.
    const payload = withoutPins(spec.payload) as Record<string, unknown>;
    const request = await createRequest({
      action: spec.action,
      entity: spec.entity,
      entityId: spec.entityId,
      branchId: spec.branchId,
      summary: spec.summary,
      amount: spec.amount,
      payload,
      matches: e.matches,
      requestedBy: ctx.actor.userId,
    });
    res.status(202).json({
      success: true,
      data: {
        approvalRequired: true,
        approvalRequestId: request.id,
        types: e.matches.map((m) => m.type),
        message: 'Sent for approval',
      },
    });
  }
}
