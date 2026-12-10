import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { clean, drawText, registerPdfFonts, splitRuns, textHeight } from '../src/lib/pdf-fonts.js';

const SAMPLES = {
  tamil: 'ஸ்ரீ முருகன் அடகு கடை கொடுத்தல்',
  devanagari: 'श्री लक्ष्मी गोल्ड फाइनेंस क्षत्रिय',
  kannada: 'ಶ್ರೀ ವೆಂಕಟೇಶ್ವರ ಬ್ಯಾಂಕರ್ಸ್ ಕೃಷ್ಣಪ್ಪ',
  // Words that crash fontkit's mark positioning unless the fallback is used.
  malayalam: 'ശ്രീ ലക്ഷ്മി ഗോൾഡ് ലോൺ തൃശ്ശൂർ',
  telugu: 'శ్రీ వెంకటేశ్వర బ్యాంకర్స్ కృష్ణ',
};

function render(draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  registerPdfFonts(doc);
  draw(doc);
  doc.end();
  return done;
}

describe('splitRuns', () => {
  it('splits mixed text by script and keeps spaces and the rupee sign in Latin fonts', () => {
    expect(splitRuns('R. Kumar / ஆர். குமார் ₹500').map((r) => [r.script, r.text])).toEqual([
      ['latin', 'R. Kumar / '],
      ['tamil', 'ஆர்'],
      ['latin', '. '],
      ['tamil', 'குமார்'],
      ['latin', ' '],
      ['latinExt', '₹'],
      ['latin', '500'],
    ]);
  });

  it('keeps joiners with the run they are in', () => {
    expect(splitRuns('क्‍ष').map((r) => r.script)).toEqual(['devanagari']);
  });
});

describe('drawText', () => {
  for (const [script, text] of Object.entries(SAMPLES)) {
    it(`renders ${script} mixed with English and the rupee sign, regular and bold`, async () => {
      const pdf = await render((doc) => {
        const line = `Customer ${text} ₹1,25,000.00`;
        drawText(doc, line, 'regular', 40, 40, { width: 300 });
        drawText(doc, line, 'bold', undefined, undefined, { width: 300 });
        expect(textHeight(doc, line, 'bold', { width: 120 })).toBeGreaterThan(0);
      });
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    });
  }
});

describe('clean', () => {
  it('removes control characters and extra spaces but keeps other scripts', () => {
    expect(clean('  சாந்தி\n\tT  ')).toBe('சாந்தி T');
    expect(clean(null)).toBe('');
  });
});
