import { Router } from 'express';
import type { Line } from '../billing/pricing.js';
import { verifyLinkToken } from '../lib/auth.js';
import { iso } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { receiptPdf } from '../lib/receipt-pdf.js';

/** Receipt PDF by a 10-minute signed link (for shop owners), or with an admin token. */
export const receiptRouter = Router();

receiptRouter.get('/:id/pdf', async (req, res, next) => {
  try {
    let ok = false;
    try {
      ok = verifyLinkToken<{ receiptId: number }>(String(req.query.t ?? '')).receiptId === Number(req.params.id);
    } catch {
      ok = false;
    }
    if (!ok) throw new AppError(401, 'INVALID_LINK', 'This link has expired');
    const r = await prisma.receipt.findUniqueOrThrow({ where: { id: Number(req.params.id) }, include: { client: true } });
    const pdf = await receiptPdf({
      number: r.number,
      date: iso(r.paidAt ?? r.dueOn)!,
      shopName: r.client.shopName,
      ownerName: r.client.ownerName,
      state: r.client.state,
      description: r.description,
      lines: r.lines as unknown as Line[],
      amount: r.amount,
      method: r.method === 'manual' ? 'bank transfer / cheque' : 'UPI',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${r.number}.pdf"`);
    res.send(pdf);
  } catch (e) {
    next(e);
  }
});
