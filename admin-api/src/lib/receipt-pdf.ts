import PDFDocument from 'pdfkit';
import { env } from './env.js';

/** Payment receipt (no GST while Cyberzio is not GST-registered). Helvetica has no ₹ glyph, so "Rs." is used. */
export function receiptPdf(r: {
  number: string;
  date: string;
  shopName: string;
  ownerName: string;
  state: string;
  description: string;
  lines: { label: string; amount: number }[];
  amount: number;
  method: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const rs = (n: number) => `Rs. ${n.toLocaleString('en-IN')}`;
    const c = env.company;

    doc.fontSize(18).text('Payment receipt', { continued: false });
    doc.moveDown(0.3).fontSize(10).fillColor('#555').text(`${r.number} · ${r.date}`);
    doc.moveDown(1).fillColor('#000').fontSize(11).text(c.name);
    if (c.address) doc.fontSize(9).fillColor('#555').text(c.address);
    if (c.gstin) doc.text(`GSTIN ${c.gstin}`);
    doc.moveDown(1).fillColor('#000').fontSize(10).text('Received from', { underline: true });
    doc.text(`${r.shopName}`).text(`${r.ownerName}${r.state ? ` · ${r.state}` : ''}`);
    doc.moveDown(1).text(r.description);
    doc.moveDown(0.5);
    const top = doc.y;
    r.lines.forEach((l, i) => {
      const y = top + i * 18;
      doc.text(l.label, 50, y, { width: 360 });
      doc.text(rs(l.amount), 420, y, { width: 125, align: 'right' });
    });
    const y = top + r.lines.length * 18 + 8;
    doc.moveTo(50, y).lineTo(545, y).stroke('#ccc');
    doc.fontSize(11).text('Total paid', 50, y + 8).text(rs(r.amount), 420, y + 8, { width: 125, align: 'right' });
    doc.fontSize(9).fillColor('#555').text(`Paid by ${r.method}.`, 50, y + 36);
    if (!c.gstin) doc.text('This is a payment receipt, not a tax invoice. No GST is charged.', 50, y + 50);
    doc.end();
  });
}
