import { prisma } from './prisma.js';
import { requireTenantId } from './tenant-context.js';

/**
 * Old loan QR text (customer name, ID and mobile in plain text). New loans carry an opaque
 * packet code instead (modules/vault). Kept only so labels printed before the change still
 * scan for one release; remove after that.
 * @deprecated
 */
export function buildLoanQrPayload(params: {
  customerName: string;
  customerId: number;
  mobileNo: string;
  receiptNo: number;
}): string {
  return [
    `Customer: ${params.customerName}`,
    `ID: ${params.customerId}`,
    `Mobile: ${params.mobileNo || '—'}`,
    `Receipt: ${params.receiptNo}`,
  ].join('\n');
}

/** Whether the QR is printed on the pawn ticket. Packets and labels exist either way. */
export async function isQrCodesEnabled(): Promise<boolean> {
  const row = await prisma.organizationSettings.findUnique({ where: { tenantId: requireTenantId() } });
  return row?.qrCodesEnabled ?? false;
}

/** Gives the loan its packet code (no personal data). */
export async function assignQrCodeToLoan(loanId: number): Promise<void> {
  const { ensurePacket } = await import('../modules/vault/vault.service.js');
  await prisma.$transaction((tx) => ensurePacket(tx, BigInt(loanId), null));
}

export async function backfillQrCodesForOpenLoans(): Promise<void> {
  const { backfillPackets } = await import('../modules/vault/vault.service.js');
  while ((await backfillPackets(500)) > 0) {
    /* next batch */
  }
}

/** @deprecated Use assignQrCodeToLoan */
export const assignQrCodesToLoan = assignQrCodeToLoan;
/** @deprecated Use buildLoanQrPayload */
export const buildLoanItemQrPayload = buildLoanQrPayload;
