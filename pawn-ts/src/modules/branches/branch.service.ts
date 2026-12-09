import { assertWithinLimit } from '../../lib/entitlements.js';
import { ensureGlAccounts } from '../../lib/gl-posting.js';
import { copyInterestSlabs, seedInterestSlabsForBranch } from '../../lib/interest-slabs.js';
import { invalidateTenantBranches } from '../../lib/tenant-cache.js';
import { requireTenantId } from '../../lib/tenant-context.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../shared/errors.js';
import type { z } from 'zod';
import { type createBranchSchema, type updateBranchSchema } from './branch.schema.js';

function serializeBranch(b: {
  id: number;
  code: string;
  name: string;
  address: string;
  landline: string;
  phone: string;
  whatsapp: string;
  isActive: boolean;
  state?: string | null;
  licenceNo?: string | null;
  licenceExpiry?: Date | null;
  interestCapMonthly?: { toString(): string } | null;
  receiptLanguage?: string | null;
  gstin?: string | null;
}) {
  return {
    state: b.state ?? null,
    licenceNo: b.licenceNo ?? null,
    licenceExpiry: b.licenceExpiry ? b.licenceExpiry.toISOString().slice(0, 10) : null,
    interestCapMonthly: b.interestCapMonthly == null ? null : Number(b.interestCapMonthly.toString()),
    receiptLanguage: b.receiptLanguage ?? null,
    gstin: b.gstin ?? null,
    id: b.id,
    code: b.code,
    name: b.name,
    address: b.address,
    landline: b.landline,
    phone: b.phone,
    whatsapp: b.whatsapp,
    isActive: b.isActive,
  };
}

export async function listBranches(activeOnly = true) {
  const rows = await prisma.branch.findMany({
    where: activeOnly ? { isActive: true } : undefined,
    orderBy: { name: 'asc' },
  });
  return rows.map(serializeBranch);
}

export async function createBranch(input: z.infer<typeof createBranchSchema>) {
  const existing = await prisma.branch.findFirst({ where: { code: input.code } });
  if (existing) throw new AppError(409, 'DUPLICATE_CODE', 'Branch code already exists');
  await assertWithinLimit(requireTenantId(), 'branches', await prisma.branch.count({ where: { isActive: true } }));

  const branch = await prisma.branch.create({
    data: {
      code: input.code,
      name: input.name,
      address: input.address ?? '',
      landline: input.landline ?? '',
      phone: input.phone ?? '',
      whatsapp: input.whatsapp ?? '',
      state: input.state ?? null,
      licenceNo: input.licenceNo || null,
      licenceExpiry: input.licenceExpiry ? new Date(`${input.licenceExpiry}T00:00:00Z`) : null,
      interestCapMonthly: input.interestCapMonthly ?? null,
      receiptLanguage: input.receiptLanguage ?? null,
    },
  });

  // New branches start with the interest slabs of the shop's first branch (or the defaults).
  const source = await prisma.branch.findFirst({
    where: { id: { not: branch.id } },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  if (source) await copyInterestSlabs(source.id, branch.id);
  else await seedInterestSlabsForBranch(branch.id);
  // Its own chart of accounts, so app postings (renewal fees, vendors, bank loans) work from day one.
  await ensureGlAccounts(branch.id);
  invalidateTenantBranches(requireTenantId());

  return serializeBranch(branch);
}

export async function updateBranch(id: number, input: z.infer<typeof updateBranchSchema>) {
  const existing = await prisma.branch.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');

  const branch = await prisma.branch.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.address !== undefined ? { address: input.address } : {}),
      ...(input.landline !== undefined ? { landline: input.landline } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.whatsapp !== undefined ? { whatsapp: input.whatsapp } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.state !== undefined ? { state: input.state } : {}),
      ...(input.licenceNo !== undefined ? { licenceNo: input.licenceNo || null } : {}),
      ...(input.licenceExpiry !== undefined ? { licenceExpiry: input.licenceExpiry ? new Date(`${input.licenceExpiry}T00:00:00Z`) : null } : {}),
      ...(input.interestCapMonthly !== undefined ? { interestCapMonthly: input.interestCapMonthly } : {}),
      ...(input.receiptLanguage !== undefined ? { receiptLanguage: input.receiptLanguage } : {}),
    },
  });

  return serializeBranch(branch);
}

export async function deleteBranch(id: number) {
  const existing = await prisma.branch.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
  if (!existing.isActive) {
    throw new AppError(409, 'BRANCH_INACTIVE', 'Branch is already inactive');
  }

  const activeCount = await prisma.branch.count({ where: { isActive: true } });
  if (activeCount <= 1) {
    throw new AppError(409, 'LAST_BRANCH', 'Cannot deactivate the only active branch');
  }

  const branch = await prisma.branch.update({
    where: { id },
    data: { isActive: false },
  });

  return { id, code: branch.code, name: branch.name, deleted: true };
}
