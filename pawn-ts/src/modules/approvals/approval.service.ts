import { requireTenantId } from '../../lib/tenant-context.js';
import { getEntitlements, hasFeature } from '../../lib/entitlements.js';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import type { AppUserRole } from '../../lib/rbac.js';
import { assertSecurityPin } from '../../lib/security.js';
import { AppError } from '../../shared/errors.js';
import { getCashLimit } from '../settings/organization.service.js';
import {
  APPROVAL_TYPES,
  DEFAULT_RULES,
  approverRolesFor,
  endOfDayIndia,
  matchRules,
  type Actor,
  type ApprovalCheck,
  type ApprovalCtx,
  type ApprovalType,
  type RuleConfig,
} from './approval-rules.js';

/** Thrown by a service when the action needs a second person; the route turns it into a request. */
export class ApprovalRequiredError extends AppError {
  constructor(public matches: ApprovalCheck[]) {
    super(202, 'APPROVAL_REQUIRED', 'Sent for approval', { types: matches.map((m) => m.type) });
  }
}

function toConfig(row: { type: string; thresholdAmount: Prisma.Decimal | null; approverRoles: unknown; enabled: boolean }): RuleConfig {
  return {
    type: row.type as ApprovalType,
    thresholdAmount: row.thresholdAmount == null ? null : Number(row.thresholdAmount),
    approverRoles: (Array.isArray(row.approverRoles) ? row.approverRoles : []) as AppUserRole[],
    enabled: row.enabled,
  };
}

/** The shop's rules; missing ones are created with the defaults. */
export async function getRules(): Promise<RuleConfig[]> {
  const rows = await prisma.approvalRule.findMany();
  const have = new Set(rows.map((r) => r.type));
  for (const d of DEFAULT_RULES) {
    if (have.has(d.type)) continue;
    rows.push(
      await prisma.approvalRule.create({
        data: { type: d.type, thresholdAmount: d.thresholdAmount, approverRoles: d.approverRoles, enabled: d.enabled },
      })
    );
  }
  return APPROVAL_TYPES.map((t) => toConfig(rows.find((r) => r.type === t)!));
}

export async function updateRule(
  type: ApprovalType,
  input: { thresholdAmount?: number | null; approverRoles?: AppUserRole[]; enabled?: boolean }
) {
  await getRules();
  const row = await prisma.approvalRule.findFirst({ where: { type } });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Rule not found');
  if (input.approverRoles && !input.approverRoles.includes('SUPER_ADMIN')) {
    input.approverRoles = ['SUPER_ADMIN', ...input.approverRoles];
  }
  const updated = await prisma.approvalRule.update({
    where: { id: row.id },
    data: {
      ...(input.thresholdAmount !== undefined ? { thresholdAmount: input.thresholdAmount } : {}),
      ...(input.approverRoles ? { approverRoles: input.approverRoles } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    },
  });
  return toConfig(updated);
}

/** Call before doing anything: throws ApprovalRequiredError when a rule applies. */
export async function requireApproval(checks: ApprovalCheck[], ctx: ApprovalCtx | undefined) {
  if (!ctx || ctx.approved || checks.length === 0) return;
  // Plans without manager approvals: rules are not applied.
  if (!hasFeature(await getEntitlements(requireTenantId()), 'approvals')) return;
  const [rules, cashLimit] = await Promise.all([getRules(), getCashLimit()]);
  const matches = matchRules(checks, rules, ctx.actor, cashLimit);
  if (matches.length) throw new ApprovalRequiredError(matches);
}

/** Security PIN for direct actions; an approved request was already checked by a person. */
export function assertPinUnlessApproved(pin: string | undefined, ctx: ApprovalCtx | undefined) {
  if (ctx?.approved) return;
  assertSecurityPin(pin ?? '');
}

export async function createRequest(input: {
  action: string;
  entity: string;
  entityId?: string | number | bigint | null;
  branchId?: number | null;
  summary: string;
  amount?: number | null;
  payload: unknown;
  matches: ApprovalCheck[];
  requestedBy: number;
}) {
  const row = await prisma.approvalRequest.create({
    data: {
      action: input.action,
      entity: input.entity,
      entityId: input.entityId != null ? String(input.entityId) : null,
      branchId: input.branchId ?? null,
      types: input.matches.map((m) => m.type),
      summary: [input.summary, ...input.matches.map((m) => m.reason)].join(' · ').slice(0, 500),
      amount: input.amount ?? null,
      payload: input.payload as Prisma.InputJsonValue,
      requestedBy: input.requestedBy,
      expiresAt: endOfDayIndia(),
    },
  });
  return row;
}

async function expireOld() {
  await prisma.approvalRequest.updateMany({
    where: { status: 'pending', expiresAt: { lt: new Date() } },
    data: { status: 'expired' },
  });
}

export async function listRequests(params: { status?: string; branchId?: number; page: number; limit: number }) {
  await expireOld();
  const where: Prisma.ApprovalRequestWhereInput = {
    ...(params.status ? { status: params.status } : {}),
    ...(params.branchId ? { branchId: params.branchId } : {}),
  };
  const [rows, total, users, rules] = await Promise.all([
    prisma.approvalRequest.findMany({
      where,
      orderBy: { requestedAt: 'desc' },
      skip: (params.page - 1) * params.limit,
      take: params.limit,
    }),
    prisma.approvalRequest.count({ where }),
    prisma.user.findMany({ select: { id: true, name: true } }),
    getRules(),
  ]);
  const name = new Map(users.map((u) => [u.id, u.name]));
  return {
    items: rows.map((r) => ({
      id: r.id,
      types: r.types,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      branchId: r.branchId,
      summary: r.summary,
      amount: r.amount == null ? null : Number(r.amount),
      status: r.status,
      requestedBy: r.requestedBy,
      requestedByName: name.get(r.requestedBy) ?? '',
      requestedAt: r.requestedAt.toISOString(),
      decidedBy: r.decidedBy,
      decidedByName: r.decidedBy ? (name.get(r.decidedBy) ?? '') : null,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      comment: r.comment,
      expiresAt: r.expiresAt.toISOString(),
      result: r.result,
      error: r.error,
      approverRoles: approverRolesFor(r.types as ApprovalType[], rules),
    })),
    pagination: { page: params.page, limit: params.limit, total, totalPages: Math.ceil(total / params.limit) },
  };
}

export async function pendingCount(branchId?: number) {
  await expireOld();
  return prisma.approvalRequest.count({ where: { status: 'pending', ...(branchId ? { branchId } : {}) } });
}

export type Executor = (payload: Record<string, unknown>, ctx: ApprovalCtx) => Promise<unknown>;
const executors = new Map<string, Executor>();

/** Services register how to carry out an approved action (see approval-executors.ts). */
export function registerExecutor(action: string, fn: Executor) {
  executors.set(action, fn);
}

export async function decide(
  id: number,
  approver: Actor,
  input: { decision: 'approve' | 'reject'; comment?: string }
) {
  await expireOld();
  const req = await prisma.approvalRequest.findUnique({ where: { id } });
  if (!req) throw new AppError(404, 'NOT_FOUND', 'Approval request not found');
  if (req.status !== 'pending') {
    throw new AppError(409, 'NOT_PENDING', req.status === 'expired' ? 'This request expired at day close' : 'Already decided');
  }
  if (req.requestedBy === approver.userId) {
    throw new AppError(403, 'SELF_APPROVAL', 'You cannot approve your own request');
  }
  const rules = await getRules();
  const roles = approverRolesFor(req.types as ApprovalType[], rules);
  if (!roles.includes(approver.role)) {
    throw new AppError(403, 'FORBIDDEN', 'Your role cannot approve this request');
  }
  if (input.decision === 'reject') {
    if (!input.comment?.trim()) throw new AppError(422, 'VALIDATION_ERROR', 'Give a reason for rejecting');
    return prisma.approvalRequest.update({
      where: { id },
      data: { status: 'rejected', decidedBy: approver.userId, decidedAt: new Date(), comment: input.comment.trim() },
    });
  }

  const run = executors.get(req.action);
  if (!run) throw new AppError(500, 'NO_EXECUTOR', `No handler for ${req.action}`);

  // Claim it first so a double click cannot run the action twice.
  const claimed = await prisma.approvalRequest.updateMany({
    where: { id, status: 'pending' },
    data: { status: 'processing', decidedBy: approver.userId, decidedAt: new Date(), comment: input.comment?.trim() || null },
  });
  if (claimed.count === 0) throw new AppError(409, 'NOT_PENDING', 'Already decided');
  const requester = await prisma.user.findUnique({ where: { id: req.requestedBy }, select: { role: true } });
  try {
    const result = await run(req.payload as Record<string, unknown>, {
      actor: { userId: req.requestedBy, role: (requester?.role ?? 'CASHIER') as AppUserRole },
      approved: true,
    });
    return prisma.approvalRequest.update({
      where: { id },
      data: { status: 'approved', result: JSON.parse(JSON.stringify(result ?? null, (_k, v) => (typeof v === 'bigint' ? Number(v) : v))) },
    });
  } catch (e) {
    return prisma.approvalRequest.update({
      where: { id },
      data: { status: 'failed', error: (e instanceof Error ? e.message : String(e)).slice(0, 1000) },
    });
  }
}
