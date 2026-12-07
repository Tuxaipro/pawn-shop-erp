/**
 * A copy of the pawn ticket as a PDF, for download from the app and the customer portal.
 *
 * English only (the printed ticket at the counter stays the legal original, in the receipt
 * language). Amounts use "Rs." because the built-in PDF fonts have no rupee sign. The QR code
 * holds only the packet code, never customer details. The mobile number is partly hidden.
 */
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { AppError } from '../shared/errors.js';
import { formatDateOnly } from './loan-dates.js';
import { dec } from './loan-helper.js';
import { prisma } from './prisma.js';
import { commodityLabel, ensureCommodityIdCache } from './interest.js';
import { STATES, type StateCode } from './registers.js';

const rs = (n: number) => `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ddmmyyyy = (d: Date) => formatDateOnly(d).split('-').reverse().join('-');

/** Only Latin text renders in the built-in fonts; anything else is dropped. */
const latin = (s: string | null | undefined) => (s ?? '').replace(/[^\x20-\x7E -ÿ]/g, '').replace(/\s+/g, ' ').trim();

export function maskMobile(m: string | null | undefined) {
  const d = (m ?? '').replace(/\D/g, '');
  return d.length >= 4 ? `XXXXXX${d.slice(-4)}` : '';
}

export async function loadTicketData(loanId: bigint) {
  await ensureCommodityIdCache();
  const loan = await prisma.loan.findUnique({
    where: { id: loanId },
    include: {
      customer: true,
      branch: true,
      items: { include: { subCategory: true, item: true, purity: true } },
      packet: { select: { code: true } },
    },
  });
  if (!loan) throw new AppError(404, 'LOAN_NOT_FOUND', 'Loan not found');
  const org = await prisma.organizationSettings.findFirst({ select: { companyName: true, proprietor: true } });
  return { loan, org };
}

export async function pawnTicketPdf(loanId: bigint): Promise<Buffer> {
  const { loan, org } = await loadTicketData(loanId);
  const b = loan.branch;
  const state = b.state && b.state in STATES ? STATES[b.state as StateCode] : null;
  const commodity = commodityLabel(loan.commodityTypeId);

  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Pawn ticket ${loan.invoiceNo}`, Author: latin(org?.companyName) } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  // Header
  doc.font('Helvetica-Bold').fontSize(16).text(latin(org?.companyName) || latin(b.name) || 'Pawn shop', left, 40, { width: width - 110 });
  doc.font('Helvetica').fontSize(9).fillColor('#334155');
  const contact = [latin(b.name), latin(b.address), b.phone ? `Phone ${latin(b.phone)}` : ''].filter(Boolean).join(' · ');
  if (contact) doc.text(contact, { width: width - 110 });
  if (state || b.licenceNo) doc.text([state?.act, b.licenceNo ? `Licence no. ${latin(b.licenceNo)}` : ''].filter(Boolean).join(' · '), { width: width - 110 });

  if (loan.packet?.code) {
    const qr = await QRCode.toBuffer(loan.packet.code, { margin: 0, width: 160, errorCorrectionLevel: 'M' });
    doc.image(qr, left + width - 80, 40, { width: 80 });
    doc.font('Helvetica').fontSize(7).fillColor('#334155').text(loan.packet.code, left + width - 100, 124, { width: 100, align: 'center' });
  }

  doc.moveDown(1.2);
  let y = Math.max(doc.y, loan.packet?.code ? 140 : doc.y) + 6;
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12).text('PAWN TICKET - CUSTOMER COPY', left, y, { width, align: 'center' });
  y = doc.y + 8;

  // Key facts table
  const rows: Array<[string, string]> = [
    ['Ticket no.', String(loan.invoiceNo)],
    ['Loan date', ddmmyyyy(loan.loanDate)],
    ['Renewal date', ddmmyyyy(loan.renewalDate)],
    ['Customer', latin(loan.customer.name) || `Customer ${loan.customer.customerId}`],
    ['Father / husband', latin(loan.customer.fatherHusbandName)],
    ['Address', latin(loan.customer.address1)],
    ['Mobile', maskMobile(loan.customer.mobileNo)],
    ['Loan amount', `${rs(dec(loan.loanAmount))}${loan.loanAmountWords ? `  (${latin(loan.loanAmountWords)})` : ''}`],
    ['Interest', `${dec(loan.interest)}% per month`],
  ];
  const labelW = 120;
  doc.fontSize(10);
  for (const [label, value] of rows) {
    if (!value) continue;
    const h = Math.max(doc.heightOfString(value, { width: width - labelW - 12 }), 12) + 6;
    doc.rect(left, y, labelW, h).fillAndStroke('#f1f5f9', '#cbd5e1');
    doc.rect(left + labelW, y, width - labelW, h).stroke('#cbd5e1');
    doc.fillColor('#334155').font('Helvetica').text(label, left + 6, y + 4, { width: labelW - 12 });
    doc.fillColor('#0f172a').font('Helvetica-Bold').text(value, left + labelW + 6, y + 4, { width: width - labelW - 12 });
    y += h;
  }

  // Items
  y += 14;
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text(`${commodity} items pledged`, left, y);
  y = doc.y + 4;
  const cols = [
    { h: '#', w: 22 },
    { h: 'Item', w: 150 },
    { h: 'Purity', w: 70 },
    { h: 'Qty', w: 34 },
    { h: 'Gross g', w: 62 },
    { h: 'Stone g', w: 56 },
    { h: 'Wastage g', w: 62 },
    { h: 'Net g', w: width - (22 + 150 + 70 + 34 + 62 + 56 + 62) },
  ];
  const drawRow = (cells: string[], bold: boolean, fill?: string) => {
    let x = left;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    const h = Math.max(...cells.map((c, i) => doc.heightOfString(c, { width: cols[i]!.w - 6 }))) + 6;
    cells.forEach((c, i) => {
      const w = cols[i]!.w;
      if (fill) doc.rect(x, y, w, h).fillAndStroke(fill, '#cbd5e1');
      else doc.rect(x, y, w, h).stroke('#cbd5e1');
      doc.fillColor('#0f172a').text(c, x + 3, y + 3, { width: w - 6, align: i >= 3 ? 'right' : 'left' });
      x += w;
    });
    y += h;
  };
  drawRow(cols.map((c) => c.h), true, '#f1f5f9');
  let net = 0;
  loan.items.forEach((it, i) => {
    net += dec(it.netWeight);
    drawRow(
      [
        String(i + 1),
        [latin(it.subCategory.nameEn), latin(it.item.nameEn)].filter(Boolean).join(' - '),
        commodityLabel(loan.commodityTypeId) === 'Silver' ? '-' : latin(it.purity.nameEng),
        String(it.noOfItems),
        dec(it.grossWeight).toFixed(3),
        dec(it.stoneWeight).toFixed(3),
        dec(it.wastageWeight).toFixed(3),
        dec(it.netWeight).toFixed(3),
      ],
      false
    );
  });
  drawRow(['', 'Total', '', String(loan.items.reduce((s, i) => s + i.noOfItems, 0)), '', '', '', net.toFixed(3)], true);

  y += 16;
  doc.font('Helvetica').fontSize(8.5).fillColor('#475569').text(
    'This is a copy of your pawn ticket for your records. Bring the original printed ticket and your ID to the shop to renew or redeem the loan. ' +
      'The QR code shows only the packet number of your sealed items.',
    left,
    y,
    { width }
  );
  doc.text(`Generated on ${ddmmyyyy(new Date())}.`, { width });

  doc.end();
  return done;
}
