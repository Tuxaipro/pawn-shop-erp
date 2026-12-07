import { Router } from 'express';
import { z } from 'zod';
import { requirePermission, resolveBranchId } from '../../middleware/auth.js';
import { handle } from '../../shared/handler.js';
import * as gst from './gst.service.js';
import * as tally from './tally.service.js';

export const gstRouter = Router();

const optBranch = z.coerce.number().int().positive().optional();
const branchOf = (req: Parameters<typeof resolveBranchId>[0], raw?: unknown) => resolveBranchId(req, optBranch.parse(raw ?? req.query.branchId));
const idParam = (v: unknown) => z.coerce.number().int().positive().parse(v);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

gstRouter.get('/settings', handle((req) => gst.getGstSettings(branchOf(req))));
gstRouter.put(
  '/settings',
  requirePermission('branches.write'),
  handle((req) => {
    const body = z
      .object({
        branchId: z.number().int().positive().optional(),
        enabled: z.boolean().optional(),
        gstin: z.string().trim().max(15).optional(),
        stateCode: z.string().regex(/^\d{2}$/).or(z.literal('')).optional(),
      })
      .parse(req.body);
    return gst.updateGstSettings(branchOf(req, body.branchId), body);
  })
);

gstRouter.get('/tax-codes', handle(() => gst.listTaxCodes()));
gstRouter.post(
  '/tax-codes',
  requirePermission('branches.write'),
  handle((req) =>
    gst.saveTaxCode(
      z
        .object({
          id: z.number().int().positive().optional(),
          code: z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9_]+$/),
          name: z.string().trim().min(2).max(120),
          hsnSac: z.string().trim().regex(/^\d{4,8}$/),
          ratePercent: z.number().min(0).max(28),
          exempt: z.boolean(),
          kind: z.enum(['goods', 'service']),
          isActive: z.boolean().default(true),
        })
        .parse(req.body)
    )
  )
);

gstRouter.get(
  '/invoices',
  handle((req) => {
    const q = z
      .object({ from: dateStr.optional(), to: dateStr.optional(), page: z.coerce.number().int().positive().default(1), limit: z.coerce.number().int().positive().max(100).default(25) })
      .parse(req.query);
    return gst.listInvoices({ ...q, branchId: branchOf(req) });
  })
);
gstRouter.get('/invoices/:id', handle((req) => gst.getInvoice(idParam(req.params.id), branchOf(req))));
gstRouter.post(
  '/invoices',
  requirePermission('gst.write'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          branchId: z.number().int().positive().optional(),
          invoiceDate: dateStr,
          buyerName: z.string().trim().min(2).max(200),
          buyerGstin: z.string().trim().max(15).nullable().optional(),
          buyerAddress: z.string().trim().max(300).optional(),
          placeOfSupply: z.string().regex(/^\d{2}$/).nullable().optional(),
          inclusive: z.boolean().optional(),
          loanId: z.number().int().positive().nullable().optional(),
          auctionId: z.number().int().positive().nullable().optional(),
          lines: z
            .array(
              z.object({
                taxCodeId: z.number().int().positive(),
                description: z.string().trim().max(300).optional(),
                qty: z.number().positive().max(1e6).optional(),
                unit: z.string().trim().max(10).optional(),
                amount: z.number().positive().max(1e9),
              })
            )
            .min(1)
            .max(50),
        })
        .parse(req.body);
      res.status(201).json({ success: true, data: await gst.createInvoice({ ...body, branchId: branchOf(req, body.branchId) }, req.user!.sub) });
    } catch (e) {
      next(e);
    }
  }
);
gstRouter.post(
  '/invoices/:id/cancel',
  requirePermission('gst.write'),
  handle((req) => {
    const body = z.object({ branchId: z.number().int().positive().optional(), reason: z.string().trim().min(5).max(300) }).parse(req.body);
    return gst.cancelInvoice(idParam(req.params.id), branchOf(req, body.branchId), body.reason);
  })
);
gstRouter.get('/prefill/auction/:id', handle((req) => gst.prefillFromAuction(idParam(req.params.id), branchOf(req))));

/** GSTR-1 data for the accountant: JSON, or CSV per section. */
gstRouter.get('/gstr1', requirePermission('reports.read'), async (req, res, next) => {
  try {
    const q = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), section: z.enum(['b2b', 'b2cs', 'hsn']).optional() }).parse(req.query);
    const data = await gst.gstr1(branchOf(req), q.month);
    if (!q.section) return void res.json({ success: true, data });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gstr1-${q.section}-${q.month}.csv"`);
    res.send(gst.toCsv(data[q.section] as unknown as Record<string, unknown>[]));
  } catch (e) {
    next(e);
  }
});

// ─── Tally ────────────────────────────────────────────────────────────────

gstRouter.get('/tally/ledgers', handle((req) => tally.getLedgerMap(branchOf(req))));
gstRouter.put(
  '/tally/ledgers',
  requirePermission('gl.write'),
  handle((req) => {
    const body = z
      .object({
        branchId: z.number().int().positive().optional(),
        items: z.array(z.object({ key: z.string().max(40), ledgerName: z.string().trim().min(1).max(200), parentGroup: z.string().trim().min(1).max(100) })).max(40),
      })
      .parse(req.body);
    return tally.saveLedgerMap(branchOf(req, body.branchId), body.items);
  })
);

gstRouter.get('/tally/masters.xml', requirePermission('reports.read'), async (req, res, next) => {
  try {
    const xml = await tally.mastersXml(branchOf(req));
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="tally-ledgers.xml"');
    res.send(xml);
  } catch (e) {
    next(e);
  }
});

gstRouter.get('/tally/vouchers.xml', requirePermission('reports.read'), async (req, res, next) => {
  try {
    const q = z.object({ from: dateStr, to: dateStr }).parse(req.query);
    const { xml } = await tally.vouchersXml(branchOf(req), q.from, q.to);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="tally-vouchers-${q.from}-to-${q.to}.xml"`);
    res.send(xml);
  } catch (e) {
    next(e);
  }
});

gstRouter.get(
  '/tally/preview',
  requirePermission('reports.read'),
  handle(async (req) => {
    const q = z.object({ from: dateStr, to: dateStr }).parse(req.query);
    const vouchers = await tally.buildVouchers(branchOf(req), q.from, q.to);
    const byType: Record<string, number> = {};
    for (const v of vouchers) byType[v.type] = (byType[v.type] ?? 0) + 1;
    return { count: vouchers.length, byType, sample: vouchers.slice(0, 20) };
  })
);

gstRouter.get('/daybook.xlsx', requirePermission('reports.read'), async (req, res, next) => {
  try {
    const q = z.object({ from: dateStr, to: dateStr }).parse(req.query);
    const buf = await tally.dayBookXlsx(branchOf(req), q.from, q.to);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="day-book-${q.from}-to-${q.to}.xlsx"`);
    res.send(buf);
  } catch (e) {
    next(e);
  }
});
