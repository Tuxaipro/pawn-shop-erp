import type { Prisma } from '@prisma/client';
import { dec } from '../../lib/loan-helper.js';
import { formatDateOnly } from '../../lib/loan-dates.js';
import { diffStockCheck, IN_VAULT_STATUSES, packetCode, parseScan, type PacketStatus } from '../../lib/packet-code.js';
import { prisma } from '../../lib/prisma.js';
import { requireTenantId } from '../../lib/tenant-context.js';
import { AppError } from '../../shared/errors.js';
import { requireApproval } from '../approvals/approval.service.js';
import type { ApprovalCtx } from '../approvals/approval-rules.js';
import { queueStaffMessage } from '../notifications/notification.service.js';
import { settingsRow } from '../settings/organization.service.js';

/** The delegates packet code needs; both the client and a transaction provide them. */
type Db = Pick<typeof prisma, 'branch' | 'vaultPacket' | 'vaultMovement' | 'loan'>;

// ─── Settings ───────────────────────────────────────────────────────────────

export async function getVaultSettings() {
  const row = await settingsRow();
  return { mode: row.vaultMode === 'full' ? ('full' as const) : ('simple' as const), scanToRelease: row.vaultScanToRelease };
}

export async function updateVaultSettings(input: { mode?: 'simple' | 'full'; scanToRelease?: boolean }) {
  await settingsRow();
  await prisma.organizationSettings.update({
    where: { tenantId: requireTenantId() },
    data: {
      ...(input.mode ? { vaultMode: input.mode } : {}),
      ...(input.scanToRelease !== undefined ? { vaultScanToRelease: input.scanToRelease } : {}),
    },
  });
  return getVaultSettings();
}

// ─── Packets ────────────────────────────────────────────────────────────────

/**
 * Gives a loan its packet (once) and stores the code as the loan's QR value. Runs inside the
 * loan's transaction so a loan never exists without its packet.
 */
export async function ensurePacket(db: Db, loanId: bigint, userId?: number | null, lockerNo?: string | null) {
  const existing = await db.vaultPacket.findUnique({ where: { loanId } });
  if (existing) return existing;
  const loan = await db.loan.findUnique({ where: { id: loanId }, select: { id: true, branchId: true, isSettled: true } });
  if (!loan) throw new AppError(404, 'NOT_FOUND', 'Loan not found');
  // Atomic per-branch counter: two counters never hand out the same number.
  const branch = await db.branch.update({
    where: { id: loan.branchId },
    data: { nextPacketNo: { increment: 1 } },
    select: { code: true, nextPacketNo: true },
  });
  const code = packetCode(branch.code, branch.nextPacketNo - 1);
  const packet = await db.vaultPacket.create({
    data: {
      branchId: loan.branchId,
      loanId: loan.id,
      code,
      lockerNo: lockerNo || null,
      status: loan.isSettled === 0 ? 'in_vault' : 'released',
      movements: { create: { action: 'labelled', userId: userId ?? null, lockerNo: lockerNo || null } },
    },
  });
  await db.loan.update({ where: { id: loan.id }, data: { qrCode: code } });
  return packet;
}

/** Labels for open loans made before packets existed (data migration; idempotent). */
export async function backfillPackets(limit = 1000) {
  const loans = await prisma.loan.findMany({
    where: { isSettled: 0, packet: null },
    select: { id: true },
    orderBy: { id: 'asc' },
    take: limit,
  });
  for (const l of loans) await prisma.$transaction((tx) => ensurePacket(tx, l.id, null));
  return loans.length;
}

async function setStatus(
  db: Db,
  packetId: number,
  status: PacketStatus,
  action: string,
  userId?: number | null,
  note?: string | null
) {
  await db.vaultPacket.update({
    where: { id: packetId },
    data: {
      status,
      lastScannedAt: action.startsWith('scan') ? new Date() : undefined,
      ...(status === 'released' ? { releasedAt: new Date() } : {}),
      movements: { create: { action, userId: userId ?? null, note: note ?? null } },
    },
  });
}

/** Called by other modules when a loan's gold moves (never throws: the packet log must not block the loan). */
export async function onLoanEvent(
  loanId: bigint,
  event: 'closed' | 'to_bank' | 'from_bank' | 'auction_hold' | 'auctioned' | 'reloaned',
  userId?: number | null
) {
  try {
    const packet = await prisma.vaultPacket.findUnique({ where: { loanId } });
    if (!packet) return;
    if (event === 'closed') {
      const { scanToRelease } = await getVaultSettings();
      // With scan-to-release on, the gold stays in the vault until a matching scan is approved.
      if (scanToRelease) await setStatus(prisma, packet.id, 'release_pending', 'release_requested', userId, 'Loan closed');
      else await setStatus(prisma, packet.id, 'released', 'released', userId, 'Loan closed (no scan required)');
    } else if (event === 'reloaned') await setStatus(prisma, packet.id, 'released', 'released', userId, 'Moved to the new loan');
    else if (event === 'to_bank') await setStatus(prisma, packet.id, 'at_bank', 'out_to_bank', userId);
    else if (event === 'from_bank') await setStatus(prisma, packet.id, 'in_vault', 'back_from_bank', userId);
    else if (event === 'auction_hold') await setStatus(prisma, packet.id, 'auction_hold', 'to_auction', userId);
    else if (event === 'auctioned') await setStatus(prisma, packet.id, 'auctioned', 'released', userId, 'Sold at auction');
  } catch (e) {
    console.error(`[vault] could not record ${event} for loan ${loanId}:`, e);
  }
}

const packetInclude = {
  loan: {
    select: {
      id: true,
      invoiceNo: true,
      loanDate: true,
      loanAmount: true,
      netWeightGold: true,
      netWeightSilver: true,
      isSettled: true,
      awaitingRelease: true,
      customer: { select: { name: true, mobileNo: true, aadhaarLast4: true } },
    },
  },
} satisfies Prisma.VaultPacketInclude;

type PacketRow = Prisma.VaultPacketGetPayload<{ include: typeof packetInclude }>;

function serializePacket(p: PacketRow) {
  return {
    id: p.id,
    code: p.code,
    status: p.status,
    lockerNo: p.lockerNo,
    sealNo: p.sealNo,
    sealedWeight: p.sealedWeight == null ? null : dec(p.sealedWeight),
    lastScannedAt: p.lastScannedAt?.toISOString() ?? null,
    movedAt: p.releasedAt?.toISOString() ?? p.lastScannedAt?.toISOString() ?? p.createdOn.toISOString(),
    loanId: Number(p.loan.id),
    receiptNo: Number(p.loan.invoiceNo),
    loanDate: formatDateOnly(p.loan.loanDate),
    loanAmount: dec(p.loan.loanAmount),
    netWeightGold: dec(p.loan.netWeightGold),
    netWeightSilver: dec(p.loan.netWeightSilver),
    loanClosed: p.loan.isSettled !== 0,
    customerName: p.loan.customer.name,
    aadhaarLast4: p.loan.customer.aadhaarLast4 || null,
  };
}

async function findByScan(text: string, branchId: number) {
  const target = parseScan(text);
  if (!target) throw new AppError(422, 'BAD_SCAN', 'Not a packet code or receipt number');
  const packet =
    'code' in target
      ? await prisma.vaultPacket.findFirst({ where: { code: target.code, branchId }, include: packetInclude })
      : await prisma.vaultPacket.findFirst({
          where: { branchId, loan: { invoiceNo: BigInt(target.receiptNo) } },
          include: packetInclude,
        });
  if (!packet) throw new AppError(404, 'PACKET_NOT_FOUND', 'No packet with this code in this branch');
  return packet;
}

export async function lookup(text: string, branchId: number) {
  const packet = await findByScan(text, branchId);
  await prisma.vaultPacket.update({ where: { id: packet.id }, data: { lastScannedAt: new Date() } });
  const movements = await prisma.vaultMovement.findMany({
    where: { packetId: packet.id },
    orderBy: { at: 'desc' },
    take: 15,
  });
  return {
    ...serializePacket(packet),
    movements: movements.map((m) => ({ action: m.action, at: m.at.toISOString(), lockerNo: m.lockerNo, note: m.note, userId: m.userId })),
  };
}

export async function listPackets(params: { branchId: number; status?: string; q?: string; page: number; limit: number }) {
  const q = params.q?.trim();
  const target = q ? parseScan(q) : null;
  const where: Prisma.VaultPacketWhereInput = {
    branchId: params.branchId,
    ...(params.status ? { status: params.status } : { status: { not: 'released' } }),
    ...(q
      ? {
          OR: [
            { code: { contains: q.toUpperCase() } },
            { lockerNo: { contains: q, mode: 'insensitive' } },
            { loan: { customer: { name: { contains: q, mode: 'insensitive' } } } },
            ...(target && 'receiptNo' in target ? [{ loan: { invoiceNo: BigInt(target.receiptNo) } }] : []),
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.vaultPacket.findMany({
      where,
      include: packetInclude,
      orderBy: [{ lastScannedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      skip: (params.page - 1) * params.limit,
      take: params.limit,
    }),
    prisma.vaultPacket.count({ where }),
  ]);
  return { items: rows.map(serializePacket), total, page: params.page, limit: params.limit };
}

export async function summary(branchId: number) {
  const open = await prisma.vaultPacket.findMany({
    where: { branchId, status: { in: [...IN_VAULT_STATUSES, 'at_bank'] } },
    select: { status: true, lockerNo: true, loan: { select: { netWeightGold: true, netWeightSilver: true, bankDeposits: { where: { isBankSettled: false }, select: { batchId: true } } } } },
  });
  let goldPackets = 0;
  let goldWeight = 0;
  let silverPackets = 0;
  let silverWeight = 0;
  let atBank = 0;
  const batches = new Set<number>();
  const lockers = new Map<string, number>();
  let releasePending = 0;
  for (const p of open) {
    if (p.status === 'at_bank') {
      atBank++;
      for (const d of p.loan.bankDeposits) if (d.batchId) batches.add(d.batchId);
      continue;
    }
    if (p.status === 'release_pending') releasePending++;
    const g = dec(p.loan.netWeightGold);
    const s = dec(p.loan.netWeightSilver);
    if (g > 0) {
      goldPackets++;
      goldWeight += g;
    } else if (s > 0) {
      silverPackets++;
      silverWeight += s;
    }
    const key = (p.lockerNo ?? '').trim().split(/[-\s/]/)[0]?.toUpperCase() || '—';
    lockers.set(key, (lockers.get(key) ?? 0) + 1);
  }
  const lastCheck = await prisma.vaultCheck.findFirst({ where: { branchId, status: 'done' }, orderBy: { finishedAt: 'desc' } });
  const openCheck = await prisma.vaultCheck.findFirst({ where: { branchId, status: 'open' }, orderBy: { startedAt: 'desc' } });
  return {
    goldPackets,
    goldWeight: Math.round(goldWeight * 1000) / 1000,
    silverPackets,
    silverWeight: Math.round(silverWeight * 1000) / 1000,
    atBank,
    bankBatches: batches.size,
    releasePending,
    lockers: [...lockers.entries()].map(([locker, count]) => ({ locker, count })).sort((a, b) => a.locker.localeCompare(b.locker)),
    lastCheck: lastCheck
      ? { id: lastCheck.id, finishedAt: lastCheck.finishedAt?.toISOString() ?? null, expected: lastCheck.expected, found: lastCheck.found }
      : null,
    openCheckId: openCheck?.id ?? null,
  };
}

export async function updatePacket(
  code: string,
  branchId: number,
  input: { lockerNo?: string | null; sealNo?: string | null; sealedWeight?: number | null },
  userId: number
) {
  const packet = await findByScan(code, branchId);
  await prisma.vaultPacket.update({
    where: { id: packet.id },
    data: {
      ...(input.lockerNo !== undefined ? { lockerNo: input.lockerNo || null } : {}),
      ...(input.sealNo !== undefined ? { sealNo: input.sealNo || null } : {}),
      ...(input.sealedWeight !== undefined ? { sealedWeight: input.sealedWeight } : {}),
      lastScannedAt: new Date(),
      movements:
        input.lockerNo !== undefined && (input.lockerNo || null) !== packet.lockerNo
          ? { create: { action: 'locker', userId, lockerNo: input.lockerNo || null, note: packet.lockerNo ? `from ${packet.lockerNo}` : null } }
          : undefined,
    },
  });
  return lookup(packet.code, branchId);
}

/** Labels to print: one per packet (50 × 25 mm). */
export async function labels(branchId: number, input: { loanIds?: number[]; codes?: string[]; unprintedSince?: string }) {
  const where: Prisma.VaultPacketWhereInput = { branchId };
  if (input.loanIds?.length) where.loanId = { in: input.loanIds.map((i) => BigInt(i)) };
  else if (input.codes?.length) where.code = { in: input.codes.map((c) => c.toUpperCase()) };
  else if (input.unprintedSince) where.createdOn = { gte: new Date(input.unprintedSince) };
  else where.status = { in: IN_VAULT_STATUSES };
  // Make sure every requested loan has a packet (old loans).
  if (input.loanIds?.length) {
    for (const id of input.loanIds) {
      const loan = await prisma.loan.findFirst({ where: { id: BigInt(id), branchId }, select: { id: true } });
      if (loan) await prisma.$transaction((tx) => ensurePacket(tx, loan.id, null));
    }
  }
  const rows = await prisma.vaultPacket.findMany({ where, include: packetInclude, orderBy: { id: 'asc' }, take: 500 });
  return rows.map((p) => {
    const s = serializePacket(p);
    return { code: s.code, receiptNo: s.receiptNo, loanDate: s.loanDate, netWeight: s.netWeightGold || s.netWeightSilver, metal: s.netWeightGold ? 'gold' : 'silver', lockerNo: s.lockerNo };
  });
}

// ─── Release (closure → scan → owner OK) ────────────────────────────────────

/**
 * Hand the gold back. The scanned packet must belong to the closed loan; a mismatch is refused.
 * Staff who are not owner/manager need approval: the owner gets a WhatsApp alert and allows it
 * in Approvals.
 */
export async function release(
  input: { scan: string; loanId?: number; idChecked: boolean; branchId: number },
  ctx: ApprovalCtx
) {
  const packet = await findByScan(input.scan, input.branchId);
  if (input.loanId != null && Number(packet.loanId) !== input.loanId) {
    throw new AppError(409, 'PACKET_MISMATCH', `This packet belongs to receipt ${packet.loan.invoiceNo}, not the loan being released`);
  }
  if (packet.loan.isSettled === 0) {
    throw new AppError(409, 'LOAN_OPEN', 'The loan is still open. Close it before releasing the gold.');
  }
  if (packet.status === 'released' || packet.status === 'auctioned') {
    throw new AppError(409, 'ALREADY_RELEASED', 'This packet has already left the vault');
  }
  if (packet.status === 'at_bank') {
    throw new AppError(409, 'AT_BANK', 'The packet is at the bank. Bring it back from the bank batch first.');
  }
  if (!input.idChecked) {
    throw new AppError(422, 'ID_NOT_CHECKED', "Check the customer's ID before releasing");
  }
  if (!ctx.approved) {
    try {
      await requireApproval([{ type: 'vault_release', reason: `Release packet ${packet.code} (receipt ${packet.loan.invoiceNo})` }], ctx);
    } catch (e) {
      await notifyOwner(packet, ctx.actor.userId).catch(() => undefined);
      throw e;
    }
  }
  await prisma.$transaction(async (tx) => {
    await setStatus(tx, packet.id, 'released', 'released', ctx.actor.userId, ctx.approved ? 'Released after owner OK' : 'Released');
    await tx.loan.update({ where: { id: packet.loanId }, data: { awaitingRelease: false } });
  });
  return { code: packet.code, receiptNo: Number(packet.loan.invoiceNo), status: 'released' as const };
}

async function notifyOwner(packet: PacketRow, userId: number) {
  const [branch, user] = await Promise.all([
    prisma.branch.findUnique({ where: { id: packet.branchId }, select: { whatsapp: true, phone: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);
  const to = branch?.whatsapp || branch?.phone;
  if (!to) return;
  await prisma.vaultMovement.create({ data: { packetId: packet.id, action: 'release_requested', userId, note: 'Owner asked on WhatsApp' } });
  await queueStaffMessage({
    templateKey: 'vault_release_ok',
    to,
    branchId: packet.branchId,
    vars: {
      packet: packet.code,
      receipt_no: String(packet.loan.invoiceNo),
      staff: user?.name ?? 'Staff',
      id_check: packet.loan.customer.aadhaarLast4 ? `Aadhaar ·${packet.loan.customer.aadhaarLast4}` : 'yes',
    },
  });
}

/** Releases waiting for a scan or the owner's OK. */
export async function pendingReleases(branchId: number) {
  const rows = await prisma.vaultPacket.findMany({
    where: { branchId, status: 'release_pending' },
    include: { ...packetInclude, movements: { orderBy: { at: 'desc' }, take: 1 } },
    orderBy: { id: 'asc' },
  });
  const approvals = await prisma.approvalRequest.findMany({
    where: { action: 'vault.release', status: 'pending', branchId },
    select: { id: true, entityId: true, requestedAt: true, requestedBy: true },
  });
  const byCode = new Map(approvals.map((a) => [a.entityId, a]));
  return rows.map((p) => {
    const a = byCode.get(p.code);
    return { ...serializePacket(p), approvalRequestId: a?.id ?? null, requestedAt: a?.requestedAt.toISOString() ?? null };
  });
}

// ─── Stock check ────────────────────────────────────────────────────────────

export async function startCheck(branchId: number, userId: number) {
  const open = await prisma.vaultCheck.findFirst({ where: { branchId, status: 'open' } });
  if (open) return getCheck(open.id, branchId);
  const expected = await prisma.vaultPacket.count({ where: { branchId, status: { in: IN_VAULT_STATUSES } } });
  const row = await prisma.vaultCheck.create({ data: { branchId, startedBy: userId, expected } });
  return getCheck(row.id, branchId);
}

async function checkOrThrow(id: number, branchId: number) {
  const row = await prisma.vaultCheck.findFirst({ where: { id, branchId } });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Stock check not found');
  return row;
}

export async function getCheck(id: number, branchId: number) {
  const row = await checkOrThrow(id, branchId);
  const scans = await prisma.vaultCheckScan.count({ where: { checkId: id } });
  return {
    id: row.id,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    expected: row.expected,
    scanned: scans,
    found: row.found,
    missing: (row.missing as unknown[]) ?? [],
    extra: (row.extra as unknown[]) ?? [],
    wrongLocker: (row.wrongLocker as unknown[]) ?? [],
  };
}

export async function scanInCheck(id: number, branchId: number, input: { scan: string; lockerNo?: string | null }) {
  const row = await checkOrThrow(id, branchId);
  if (row.status !== 'open') throw new AppError(409, 'CHECK_DONE', 'This stock check is finished');
  const target = parseScan(input.scan);
  if (!target) throw new AppError(422, 'BAD_SCAN', 'Not a packet code');
  let code: string;
  if ('code' in target) code = target.code;
  else {
    const p = await prisma.vaultPacket.findFirst({ where: { branchId, loan: { invoiceNo: BigInt(target.receiptNo) } } });
    if (!p) throw new AppError(404, 'PACKET_NOT_FOUND', 'No packet for this receipt');
    code = p.code;
  }
  await prisma.vaultCheckScan.upsert({
    where: { checkId_code: { checkId: id, code } },
    update: { lockerNo: input.lockerNo || null, at: new Date() },
    create: { checkId: id, code, lockerNo: input.lockerNo || null },
  });
  const packet = await prisma.vaultPacket.findFirst({ where: { code, branchId }, select: { status: true, lockerNo: true } });
  const result = !packet
    ? 'unknown'
    : !IN_VAULT_STATUSES.includes(packet.status as PacketStatus)
      ? `should_not_be_here:${packet.status}`
      : input.lockerNo && packet.lockerNo && input.lockerNo.trim().toUpperCase() !== packet.lockerNo.trim().toUpperCase()
        ? 'wrong_locker'
        : 'ok';
  const scanned = await prisma.vaultCheckScan.count({ where: { checkId: id } });
  return { code, result, expectedLocker: packet?.lockerNo ?? null, scanned, expected: row.expected };
}

export async function finishCheck(id: number, branchId: number, userId: number) {
  const row = await checkOrThrow(id, branchId);
  if (row.status !== 'open') return getCheck(id, branchId);
  const [packets, scans, others] = await Promise.all([
    prisma.vaultPacket.findMany({
      where: { branchId, status: { in: IN_VAULT_STATUSES } },
      select: { id: true, code: true, lockerNo: true, loan: { select: { invoiceNo: true } } },
    }),
    prisma.vaultCheckScan.findMany({ where: { checkId: id }, select: { code: true, lockerNo: true } }),
    prisma.vaultPacket.findMany({ where: { branchId, status: { notIn: IN_VAULT_STATUSES } }, select: { code: true, status: true } }),
  ]);
  const diff = diffStockCheck(
    packets.map((p) => ({ code: p.code, receiptNo: Number(p.loan.invoiceNo), lockerNo: p.lockerNo })),
    scans,
    new Map(others.map((o) => [o.code, o.status]))
  );
  const seen = new Set(scans.map((s) => s.code));
  const seenIds = packets.filter((p) => seen.has(p.code)).map((p) => p.id);
  await prisma.$transaction(async (tx) => {
    if (seenIds.length) {
      await tx.vaultPacket.updateMany({ where: { id: { in: seenIds } }, data: { lastScannedAt: new Date() } });
      await tx.vaultMovement.createMany({ data: seenIds.map((packetId) => ({ packetId, action: 'audit_seen', userId, note: `Stock check #${id}` })) });
    }
    await tx.vaultCheck.update({
      where: { id },
      data: {
        status: 'done',
        finishedAt: new Date(),
        expected: diff.expected,
        found: diff.found,
        missing: diff.missing as unknown as Prisma.InputJsonValue,
        extra: diff.extra as unknown as Prisma.InputJsonValue,
        wrongLocker: diff.wrongLocker as unknown as Prisma.InputJsonValue,
      },
    });
  });
  return getCheck(id, branchId);
}

export async function listChecks(branchId: number) {
  const rows = await prisma.vaultCheck.findMany({ where: { branchId }, orderBy: { startedAt: 'desc' }, take: 20 });
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
    expected: r.expected,
    found: r.found,
    missing: Array.isArray(r.missing) ? r.missing.length : 0,
    extra: Array.isArray(r.extra) ? r.extra.length : 0,
    wrongLocker: Array.isArray(r.wrongLocker) ? r.wrongLocker.length : 0,
  }));
}
