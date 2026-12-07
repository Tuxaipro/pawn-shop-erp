import ExcelJS from 'exceljs';
import { dec } from '../../lib/loan-helper.js';
import { formatDateOnly, parseDateOnly } from '../../lib/loan-dates.js';
import { pickName } from '../../lib/localized-name.js';
import { prisma } from '../../lib/prisma.js';
import { LICENCE_REMINDER_DAYS, licenceDaysLeft, STATES, templateFor, templatesFor, type RegisterCode, type StateCode } from '../../lib/registers.js';
import { AppError } from '../../shared/errors.js';
import { settingsRow } from '../settings/organization.service.js';

type Row = Record<string, string | number | null>;

async function branchInfo(branchId: number) {
  const b = await prisma.branch.findUnique({ where: { id: branchId } });
  if (!b) throw new AppError(404, 'NOT_FOUND', 'Branch not found');
  return b;
}

/** Registers for a state, with the branch licence. */
export async function overview(branchId: number, state?: StateCode) {
  const b = await branchInfo(branchId);
  const s = (state ?? (b.state as StateCode | null) ?? 'TN') as StateCode;
  const days = licenceDaysLeft(b.licenceExpiry);
  return {
    state: s,
    branchState: b.state,
    stateInfo: STATES[s],
    states: Object.entries(STATES).map(([code, v]) => ({ code, name: v.name })),
    templates: templatesFor(s).map((t) => ({ code: t.code, formNo: t.formNo, title: t.title, holds: t.holds, period: t.period })),
    licence: {
      licenceNo: b.licenceNo,
      licenceExpiry: b.licenceExpiry ? formatDateOnly(b.licenceExpiry) : null,
      daysLeft: days,
      remind: days != null && days <= LICENCE_REMINDER_DAYS,
    },
    interestCapMonthly: b.interestCapMonthly == null ? null : Number(b.interestCapMonthly),
  };
}

/** Licence reminder for the dashboard (60 days ahead). */
export async function licenceReminders() {
  const branches = await prisma.branch.findMany({ where: { isActive: true, licenceExpiry: { not: null } }, select: { id: true, name: true, licenceNo: true, licenceExpiry: true } });
  return branches
    .map((b) => ({ branchId: b.id, branch: b.name, licenceNo: b.licenceNo, expiry: formatDateOnly(b.licenceExpiry!), daysLeft: licenceDaysLeft(b.licenceExpiry)! }))
    .filter((b) => b.daysLeft <= LICENCE_REMINDER_DAYS)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

function articles(items: { noOfItems: number; item: { nameEn: string; nameTa: string; names: unknown } }[], lang: string) {
  return items.map((i) => `${pickName(i.item, lang)} × ${i.noOfItems}`).join(', ');
}

const addr = (c: { address1: string; address2: string; city: string }) => [c.address1, c.address2, c.city].filter((x) => x?.trim()).join(', ');

function period(from?: string, to?: string) {
  const today = new Date();
  const start = from ? parseDateOnly(from) : parseDateOnly(formatDateOnly(today));
  const endIncl = to ? parseDateOnly(to) : start;
  if (endIncl < start) throw new AppError(422, 'VALIDATION_ERROR', '"To" is before "From"');
  if (endIncl.getTime() - start.getTime() > 370 * 86400000) throw new AppError(422, 'VALIDATION_ERROR', 'At most one year at a time');
  return { start, end: new Date(endIncl.getTime() + 86400000), from: formatDateOnly(start), to: formatDateOnly(endIncl) };
}

/** Rows of a register for a period (pledge register, notice of sale, account of sale). */
export async function registerRows(branchId: number, state: StateCode, code: RegisterCode, from?: string, to?: string) {
  const tpl = templateFor(state, code);
  const lang = STATES[state].lang;
  const p = period(from, to);
  const b = await branchInfo(branchId);
  const org = await settingsRow();
  let rows: Row[] = [];

  if (code === 'pledge_register') {
    const loans = await prisma.loan.findMany({
      where: { branchId, loanDate: { gte: p.start, lt: p.end } },
      include: {
        customer: { select: { name: true, fatherHusbandName: true, address1: true, address2: true, city: true } },
        items: { include: { item: { select: { nameEn: true, nameTa: true, names: true } } } },
        topUpDetails: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: [{ loanDate: 'asc' }, { invoiceNo: 'asc' }],
    });
    rows = loans.map((l, i) => ({
      sl: i + 1,
      receiptNo: Number(l.invoiceNo),
      loanDate: formatDateOnly(l.loanDate),
      customerName: l.customer.name,
      fatherName: l.customer.fatherHusbandName,
      address: addr(l.customer),
      articles: articles(l.items, lang),
      itemCount: l.items.reduce((s, x) => s + x.noOfItems, 0),
      grossWeight: Math.round(l.items.reduce((s, x) => s + dec(x.grossWeight || x.netWeight), 0) * 1000) / 1000,
      netWeight: Math.round(l.items.reduce((s, x) => s + dec(x.netWeight), 0) * 1000) / 1000,
      loanAmount: dec(l.loanAmount),
      interestRate: dec(l.interest),
      redemptionDate: l.isSettled === 1 && l.loanSettledDate ? formatDateOnly(l.loanSettledDate) : null,
      amountPaid: l.isSettled === 1 ? (l.topUpDetails[0] ? dec(l.topUpDetails[0].totPayAmt) : dec(l.settledAmount)) : null,
      remarks: l.isSettled === 2 ? 'Renewed' : l.defaultStatus ? 'Default' : '',
    }));
  } else if (code === 'notice_of_sale' || code === 'account_of_sale') {
    const notices = await prisma.auctionNotice.findMany({
      where:
        code === 'notice_of_sale'
          ? { loan: { branchId }, noticeDate: { gte: p.start, lt: p.end } }
          : { loan: { branchId }, status: 'completed', completedOn: { gte: p.start, lt: p.end } },
      include: {
        loan: {
          include: {
            customer: { select: { name: true, address1: true, address2: true, city: true } },
            items: { include: { item: { select: { nameEn: true, nameTa: true, names: true } } } },
          },
        },
      },
      orderBy: { noticeDate: 'asc' },
    });
    rows = notices.map((n) => {
      const base = {
        receiptNo: Number(n.loan.invoiceNo),
        loanDate: formatDateOnly(n.loan.loanDate),
        customerName: n.loan.customer.name,
        address: addr(n.loan.customer),
        articles: articles(n.loan.items, lang),
        netWeight: Math.round(n.loan.items.reduce((s, x) => s + dec(x.netWeight), 0) * 1000) / 1000,
      };
      if (code === 'notice_of_sale') {
        return {
          ...base,
          amountDue: n.principalOutstanding != null ? dec(n.principalOutstanding) + dec(n.interestOwed ?? 0) : dec(n.loan.loanAmount),
          noticeDate: formatDateOnly(n.noticeDate),
          lastDate: n.redemptionDate ? formatDateOnly(n.redemptionDate) : null,
          auctionDate: n.auctionDate ? formatDateOnly(n.auctionDate) : null,
        };
      }
      return {
        ...base,
        auctionDate: n.auctionDate ? formatDateOnly(n.auctionDate) : n.completedOn ? formatDateOnly(n.completedOn) : null,
        buyer: n.buyerName ?? '',
        saleAmount: dec(n.saleAmount ?? 0),
        principal: dec(n.principalOutstanding ?? 0),
        interest: dec(n.interestOwed ?? 0) + dec(n.penaltyAmount),
        charges: dec(n.auctionCharges),
        surplus: dec(n.surplusRefund ?? 0),
        shortfall: dec(n.deficitAmount ?? 0),
      };
    });
  } else {
    throw new AppError(422, 'VALIDATION_ERROR', 'This form has no rows to list');
  }

  const totals: Row = {};
  for (const c of tpl.columns) {
    if (c.kind === 'money' || c.kind === 'weight') {
      totals[c.key] = Math.round(rows.reduce((s, r) => s + (typeof r[c.key] === 'number' ? (r[c.key] as number) : 0), 0) * 1000) / 1000;
    }
  }

  return {
    template: tpl,
    state: STATES[state],
    shop: { name: org.companyName || b.name, branch: b.name, address: b.address, licenceNo: b.licenceNo, gstin: b.gstin },
    from: p.from,
    to: p.to,
    rows,
    totals,
  };
}

export async function registerXlsx(branchId: number, state: StateCode, code: RegisterCode, from?: string, to?: string): Promise<Buffer> {
  const data = await registerRows(branchId, state, code, from, to);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(data.template.title.en.slice(0, 30));
  const n = data.template.columns.length;
  const font = { name: data.state.font };
  ws.addRow([`${data.shop.name} — ${data.shop.branch}`]).font = { bold: true, size: 13 };
  ws.addRow([`${data.template.title.en} / ${data.template.title.local}${data.template.formNo ? ` (${data.template.formNo})` : ''}`]).font = { ...font, bold: true };
  ws.addRow([`${data.state.act} · ${data.from} to ${data.to}${data.shop.licenceNo ? ` · Licence ${data.shop.licenceNo}` : ''}`]);
  ws.addRow([]);
  const head = ws.addRow(data.template.columns.map((c) => `${c.label.en}\n${c.label.local}`));
  head.font = { ...font, bold: true };
  head.alignment = { wrapText: true, vertical: 'middle' };
  head.height = 42;
  data.template.columns.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.width;
    if (c.kind === 'money') ws.getColumn(i + 1).numFmt = '#,##,##0.00';
    if (c.kind === 'weight') ws.getColumn(i + 1).numFmt = '0.000';
  });
  for (const r of data.rows) ws.addRow(data.template.columns.map((c) => r[c.key] ?? '')).font = font;
  const total = ws.addRow(data.template.columns.map((c, i) => (i === 0 ? 'Total' : (data.totals[c.key] ?? ''))));
  total.font = { bold: true };
  ws.mergeCells(1, 1, 1, n);
  ws.mergeCells(2, 1, 2, n);
  ws.mergeCells(3, 1, 3, n);
  ws.views = [{ state: 'frozen', ySplit: 5 }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
