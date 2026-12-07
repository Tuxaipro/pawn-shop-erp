/**
 * How each approved action is carried out: the stored payload is replayed through the same
 * service function, with `approved: true` so the approval checks and PIN are skipped.
 */
import { recordAuctionSale } from '../auctions/auction.service.js';
import { createLoan, deleteLoan, updateLoan } from '../loans/loan.service.js';
import type { CreateLoanInput, UpdateLoanInput } from '../loans/loan.schema.js';
import { closeLoan, renewLoan } from '../renewals/renewal.service.js';
import { release as releasePacket } from '../vault/vault.service.js';
import { registerExecutor } from './approval.service.js';

type P = Record<string, unknown>;

registerExecutor('loan.create', (p: P, ctx) =>
  createLoan(p.input as CreateLoanInput, p.branchId as number, ctx)
);

registerExecutor('loan.update', (p: P, ctx) =>
  updateLoan(p.loanId as number, { ...(p.input as UpdateLoanInput), securityPin: '' }, p.branchId as number, ctx)
);

registerExecutor('loan.delete', (p: P, ctx) => deleteLoan(p.loanId as number, undefined, p.branchId as number, ctx));

registerExecutor('loan.close', (p: P, ctx) => {
  const i = p.input as { settledAmount: number; loanSettledDate: string; interestDisAmt?: number };
  return closeLoan(
    p.loanId as number,
    p.branchId as number,
    i.settledAmount,
    i.loanSettledDate,
    undefined,
    i.interestDisAmt,
    ctx.actor.userId,
    ctx
  );
});

registerExecutor('loan.renew', (p: P, ctx) =>
  renewLoan(
    p.loanId as number,
    p.branchId as number,
    p.input as Parameters<typeof renewLoan>[2],
    undefined,
    ctx.actor.userId,
    ctx
  )
);

registerExecutor('auction.sale', (p: P, ctx) =>
  recordAuctionSale(p.auctionId as number, p.branchId as number, p.input as Parameters<typeof recordAuctionSale>[2], ctx)
);

registerExecutor('vault.release', (p: P, ctx) =>
  releasePacket(p.input as Parameters<typeof releasePacket>[0], ctx)
);
