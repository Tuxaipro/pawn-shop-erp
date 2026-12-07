import ExcelJS from 'exceljs';
import { dec } from '../../lib/loan-helper.js';
import { formatDateOnly, parseDateOnly } from '../../lib/loan-dates.js';
import { prisma } from '../../lib/prisma.js';
import { buildLedgerMastersXml, buildVouchersXml, DEFAULT_LEDGERS, isBalanced, tidyLines, type TallyLedger, type TallyVoucher } from '../../lib/tally.js';
import { AppError } from '../../shared/errors.js';
import { settingsRow } from '../settings/organization.service.js';

export type LedgerKey = keyof typeof DEFAULT_LEDGERS;

/** The shop's ledger names (saved per branch), filled with defaults. */
export async function getLedgerMap(branchId: number) {
  const rows = await prisma.tallyLedgerMap.findMany({ where: { branchId } });
  const saved = new Map(rows.map((r) => [r.key, r]));
  return Object.entries(DEFAULT_LEDGERS).map(([key, d]) => ({
    key,
    ledgerName: saved.get(key)?.ledgerName ?? d.name,
    parentGroup: saved.get(key)?.parentGroup ?? d.parent,
    isDefault: !saved.has(key),
  }));
}

export async function saveLedgerMap(branchId: number, items: { key: string; ledgerName: string; parentGroup: string }[]) {
  for (const i of items) {
    if (!(i.key in DEFAULT_LEDGERS)) throw new AppError(422, 'VALIDATION_ERROR', `Unknown ledger ${i.key}`);
    const data = { ledgerName: i.ledgerName.trim(), parentGroup: i.parentGroup.trim() };
    const row = await prisma.tallyLedgerMap.findFirst({ where: { branchId, key: i.key } });
    if (row) await prisma.tallyLedgerMap.update({ where: { id: row.id }, data });
    else await prisma.tallyLedgerMap.create({ data: { branchId, key: i.key, ...data } });
  }
  return getLedgerMap(branchId);
}

function range(from: string, to: string) {
  const start = parseDateOnly(from);
  const endIncl = parseDateOnly(to);
  if (endIncl < start) throw new AppError(422, 'VALIDATION_ERROR', '"To" is before "From"');
  if (endIncl.getTime() - start.getTime() > 400 * 86400000) throw new AppError(422, 'VALIDATION_ERROR', 'Export at most one year at a time');
  return { start, end: new Date(endIncl.getTime() + 86400000) };
}

/**
 * Builds vouchers from the shop's records (the same records as the cash book), with
 * principal and interest split so the accountant's ledgers are right:
 * new loans (Payment), part payments and closures (Receipt), cash book entries,
 * cash deposited in the bank (Contra) and auction sales (Receipt).
 */
export async function buildVouchers(branchId: number, from: string, to: string): Promise<TallyVoucher[]> {
  const { start, end } = range(from, to);
  const map = Object.fromEntries((await getLedgerMap(branchId)).map((l) => [l.key, l.ledgerName])) as Record<LedgerKey, string>;
  const L = (k: LedgerKey) => map[k];
  const money = (n: number) => Math.round(n * 100) / 100;
  const vouchers: TallyVoucher[] = [];

  const [newLoans, partPayments, settled, entries, deposits, auctions] = await Promise.all([
    prisma.loan.findMany({
      where: { branchId, loanDate: { gte: start, lt: end } },
      select: { id: true, invoiceNo: true, loanDate: true, loanAmount: true, advanceInterestAmount: true, customer: { select: { name: true } } },
      orderBy: { loanDate: 'asc' },
    }),
    prisma.loanPartPayment.findMany({
      where: { payDate: { gte: start, lt: end }, loan: { branchId } },
      select: { id: true, payDate: true, amount: true, principalPart: true, interestPart: true, paymentMode: true, loan: { select: { invoiceNo: true, customer: { select: { name: true } } } } },
      orderBy: { payDate: 'asc' },
    }),
    prisma.loan.findMany({
      where: { branchId, isSettled: { in: [1, 2] }, loanSettledDate: { gte: start, lt: end } },
      select: {
        id: true,
        invoiceNo: true,
        isSettled: true,
        loanSettledDate: true,
        loanAmount: true,
        settledAmount: true,
        settlementMode: true,
        customer: { select: { name: true } },
        partPayments: { select: { principalPart: true } },
        topUpDetails: { orderBy: { createdAt: 'desc' }, take: 1, select: { totPayAmt: true } },
        auctionNotice: { select: { status: true } },
      },
      orderBy: { loanSettledDate: 'asc' },
    }),
    prisma.incomeExpense.findMany({ where: { branchId, entryDate: { gte: start, lt: end } }, orderBy: { entryDate: 'asc' } }),
    prisma.cashShopDeposit.findMany({ where: { branchId, depositDate: { gte: start, lt: end } }, orderBy: { depositDate: 'asc' } }),
    prisma.auctionNotice.findMany({
      where: { loan: { branchId }, status: 'completed', completedOn: { gte: start, lt: end } },
      select: {
        id: true,
        completedOn: true,
        saleAmount: true,
        principalOutstanding: true,
        interestOwed: true,
        penaltyAmount: true,
        auctionCharges: true,
        surplusRefund: true,
        loan: { select: { invoiceNo: true } },
      },
    }),
  ]);

  for (const l of newLoans) {
    const amount = dec(l.loanAmount);
    const adv = dec(l.advanceInterestAmount);
    vouchers.push({
      date: formatDateOnly(l.loanDate),
      type: 'Payment',
      number: `LN-${l.invoiceNo}`,
      narration: `New loan, receipt ${l.invoiceNo}, ${l.customer.name}`,
      lines: [
        { ledger: L('loans'), amount },
        { ledger: L('cash'), amount: -(amount - adv) },
        { ledger: L('interest_income'), amount: -adv },
      ],
    });
  }

  for (const p of partPayments) {
    const amount = dec(p.amount);
    const principal = dec(p.principalPart);
    vouchers.push({
      date: formatDateOnly(p.payDate),
      type: 'Receipt',
      number: `PP-${p.id}`,
      narration: `Payment on receipt ${p.loan.invoiceNo}, ${p.loan.customer.name}`,
      lines: [
        { ledger: p.paymentMode === 'upi' ? L('upi_bank') : L('cash'), amount },
        { ledger: L('loans'), amount: -principal },
        { ledger: L('interest_income'), amount: -money(amount - principal) },
      ],
    });
  }

  for (const l of settled) {
    // Auctioned loans are booked from the auction sale below.
    if (l.auctionNotice?.status === 'completed') continue;
    const cash = l.topUpDetails[0] ? dec(l.topUpDetails[0].totPayAmt) : dec(l.settledAmount);
    const principal = money(dec(l.loanAmount) - l.partPayments.reduce((s, p) => s + dec(p.principalPart), 0));
    vouchers.push({
      date: formatDateOnly(l.loanSettledDate!),
      type: 'Receipt',
      number: `${l.isSettled === 1 ? 'LC' : 'RN'}-${l.invoiceNo}`,
      narration: `${l.isSettled === 1 ? 'Loan closed' : 'Loan renewed'}, receipt ${l.invoiceNo}, ${l.customer.name}`,
      lines: [
        { ledger: l.settlementMode === 'upi' ? L('upi_bank') : L('cash'), amount: cash },
        { ledger: L('loans'), amount: -principal },
        { ledger: L('interest_income'), amount: -money(cash - principal) },
      ],
    });
  }

  for (const e of entries) {
    const amount = dec(e.amount);
    const date = formatDateOnly(e.entryDate);
    const narration = e.description || 'Cash book entry';
    if (e.category === 1) vouchers.push({ date, type: 'Receipt', number: `IE-${e.id}`, narration, lines: [{ ledger: L('cash'), amount }, { ledger: L('other_income'), amount: -amount }] });
    else if (e.category === 4) vouchers.push({ date, type: 'Receipt', number: `IE-${e.id}`, narration, lines: [{ ledger: L('cash'), amount }, { ledger: L('capital'), amount: -amount }] });
    else if (e.category === 2) vouchers.push({ date, type: 'Payment', number: `IE-${e.id}`, narration, lines: [{ ledger: L('expenses'), amount }, { ledger: L('cash'), amount: -amount }] });
    else vouchers.push({ date, type: 'Payment', number: `IE-${e.id}`, narration, lines: [{ ledger: L('petty_cash'), amount }, { ledger: L('cash'), amount: -amount }] });
  }

  for (const d of deposits) {
    const amount = dec(d.amount);
    vouchers.push({
      date: formatDateOnly(d.depositDate),
      type: 'Contra',
      number: `BD-${d.id}`,
      narration: `Cash deposited in ${d.bankName}${d.reference ? ` (${d.reference})` : ''}`,
      lines: [{ ledger: L('shop_bank'), amount }, { ledger: L('cash'), amount: -amount }],
    });
  }

  for (const a of auctions) {
    const sale = dec(a.saleAmount ?? 0);
    const lines = [
      { ledger: L('cash'), amount: sale },
      { ledger: L('loans'), amount: -dec(a.principalOutstanding ?? 0) },
      { ledger: L('interest_income'), amount: -dec(a.interestOwed ?? 0) },
      { ledger: L('penalty_income'), amount: -dec(a.penaltyAmount) },
      { ledger: L('auction_charges'), amount: -dec(a.auctionCharges) },
      { ledger: L('customer_payable'), amount: -dec(a.surplusRefund ?? 0) },
    ];
    // A shortfall (sale below what was owed) is written off against interest.
    const diff = money(lines.reduce((s, x) => s + x.amount, 0));
    if (diff !== 0) lines.push({ ledger: L('interest_income'), amount: -diff });
    vouchers.push({
      date: formatDateOnly(a.completedOn!),
      type: 'Receipt',
      number: `AU-${a.id}`,
      narration: `Auction sale, receipt ${a.loan.invoiceNo}`,
      lines,
    });
  }

  vouchers.sort((x, y) => x.date.localeCompare(y.date) || x.number.localeCompare(y.number));
  for (const v of vouchers) {
    v.lines = tidyLines(v.lines);
    if (!isBalanced(v.lines)) throw new AppError(500, 'UNBALANCED', `Voucher ${v.number} does not balance`);
  }
  return vouchers.filter((v) => v.lines.length >= 2);
}

async function companyName(branchId: number) {
  const [org, branch] = await Promise.all([settingsRow(), prisma.branch.findUnique({ where: { id: branchId }, select: { name: true } })]);
  return org.companyName || branch?.name || '';
}

export async function vouchersXml(branchId: number, from: string, to: string, company?: string) {
  const vouchers = await buildVouchers(branchId, from, to);
  return { xml: buildVouchersXml(company ?? (await companyName(branchId)), vouchers), count: vouchers.length };
}

export async function mastersXml(branchId: number, company?: string) {
  const ledgers: TallyLedger[] = (await getLedgerMap(branchId)).map((l) => ({ name: l.ledgerName, parent: l.parentGroup }));
  return buildLedgerMastersXml(company ?? (await companyName(branchId)), ledgers);
}

/** Excel day book for shops not on Tally: one row per ledger line. */
export async function dayBookXlsx(branchId: number, from: string, to: string): Promise<Buffer> {
  const vouchers = await buildVouchers(branchId, from, to);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Day book');
  ws.columns = [
    { header: 'Date', key: 'date', width: 12 },
    { header: 'Voucher', key: 'type', width: 10 },
    { header: 'Number', key: 'number', width: 14 },
    { header: 'Ledger', key: 'ledger', width: 30 },
    { header: 'Debit', key: 'debit', width: 14, style: { numFmt: '#,##,##0.00' } },
    { header: 'Credit', key: 'credit', width: 14, style: { numFmt: '#,##,##0.00' } },
    { header: 'Narration', key: 'narration', width: 50 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const v of vouchers) {
    for (const l of v.lines) {
      ws.addRow({ date: v.date, type: v.type, number: v.number, ledger: l.ledger, debit: l.amount > 0 ? l.amount : null, credit: l.amount < 0 ? -l.amount : null, narration: v.narration });
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
