/**
 * Unicode text in pdfkit PDFs: the rupee sign and the Indian scripts the app supports.
 *
 * The fonts (Inter and Noto Sans, SIL Open Font License, in assets/fonts) are subset files: Latin,
 * Latin-extended (has ₹) and one per script. A string is split into runs by script and each run is
 * drawn in the matching font, so mixed text like "Murugan முருகன்" renders correctly.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type PDFKit from 'pdfkit';

const FONT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/fonts');

type Script = 'latin' | 'latinExt' | 'tamil' | 'devanagari' | 'kannada' | 'malayalam' | 'telugu';
export type Weight = 'regular' | 'bold';

const FILES: Record<Script, string> = {
  latin: 'inter-latin',
  latinExt: 'inter-latin-ext',
  tamil: 'noto-sans-tamil-tamil',
  devanagari: 'noto-sans-devanagari-devanagari',
  kannada: 'noto-sans-kannada-kannada',
  malayalam: 'noto-sans-malayalam-malayalam',
  telugu: 'noto-sans-telugu-telugu',
};

const fontName = (script: Script, weight: Weight) => `${script}-${weight}`;

/** Registers every font on the document. Call once after creating it. */
export function registerPdfFonts(doc: PDFKit.PDFDocument) {
  for (const script of Object.keys(FILES) as Script[]) {
    for (const weight of ['regular', 'bold'] as const) {
      const file = `${FILES[script]}-${weight === 'bold' ? 700 : 400}-normal.woff`;
      doc.registerFont(fontName(script, weight), path.join(FONT_DIR, file));
    }
  }
}

function scriptOf(cp: number): Script | null {
  if (cp >= 0x0b80 && cp <= 0x0bff) return 'tamil';
  if (cp >= 0x0900 && cp <= 0x097f) return 'devanagari';
  if (cp >= 0x0c80 && cp <= 0x0cff) return 'kannada';
  if (cp >= 0x0d00 && cp <= 0x0d7f) return 'malayalam';
  if (cp >= 0x0c00 && cp <= 0x0c7f) return 'telugu';
  // Joiners and the dotted circle belong to the run around them.
  if (cp === 0x200c || cp === 0x200d || cp === 0x25cc) return null;
  // Danda (।॥) is shared by the Indian scripts; keep it with the run it is in.
  if (cp === 0x0964 || cp === 0x0965) return null;
  if (cp <= 0x00ff || (cp >= 0x2000 && cp <= 0x206f) || cp === 0x20ac || cp === 0x2122 || cp === 0x2212) return 'latin';
  return 'latinExt';
}

export interface Run {
  text: string;
  script: Script;
}

/**
 * Splits text into runs of one script each. Spaces and punctuation use the Latin font (the script
 * subsets do not have them); joiners stay with the run they are in.
 */
export function splitRuns(text: string): Run[] {
  const runs: Run[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    let script = scriptOf(cp);
    const last = runs[runs.length - 1];
    if (last && script === null) {
      last.text += ch;
      continue;
    }
    script ??= 'latin';
    if (last && last.script === script) last.text += ch;
    else runs.push({ text: ch, script });
  }
  return runs;
}

/** The font a string is mostly measured in (its first non-Latin script, else Latin). */
function mainScript(text: string): Script {
  return splitRuns(text).find((r) => r.script !== 'latin' && r.script !== 'latinExt')?.script ?? 'latin';
}

/** Selects the font for a whole string (for measuring, or single-script text). */
export function useFont(doc: PDFKit.PDFDocument, weight: Weight, text = '') {
  return doc.font(fontName(mainScript(text), weight));
}

/**
 * Some Noto Malayalam and Telugu glyphs have empty mark anchors that crash fontkit's mark
 * positioning (abvm/blwm). For text that hits this, those two features are turned off; the
 * marks then sit at their default place in the glyph, which these fonts design for.
 */
const SAFE_FEATURES = { abvm: false, blwm: false };

function shapingOptions(doc: PDFKit.PDFDocument, text: string, options: PDFKit.Mixins.TextOptions) {
  try {
    doc.widthOfString(text, { ...options });
    return { ...options };
  } catch {
    // pdfkit's types list features as tags; fontkit also takes an object of on/off flags.
    return { ...options, features: { ...SAFE_FEATURES } as unknown as PDFKit.Mixins.TextOptions['features'] };
  }
}

/** Height a string takes at the current font size and the given width. */
export function textHeight(doc: PDFKit.PDFDocument, text: string, weight: Weight, options: PDFKit.Mixins.TextOptions) {
  useFont(doc, weight, text);
  return doc.heightOfString(text, shapingOptions(doc, text, options));
}

/**
 * Draws text that may mix scripts, switching fonts between runs. With x and y it starts there;
 * without them it continues from the current position like doc.text().
 */
export function drawText(
  doc: PDFKit.PDFDocument,
  text: string,
  weight: Weight,
  x?: number,
  y?: number,
  options: PDFKit.Mixins.TextOptions = {},
) {
  const runs = splitRuns(text);
  if (runs.length === 0) return doc;
  // pdfkit's line wrapper keeps the first call's options for the following continued runs, so
  // the fallback features are chosen once for the whole string.
  const safe = runs.some((run) => {
    doc.font(fontName(run.script, weight));
    return 'features' in shapingOptions(doc, run.text, {});
  });
  runs.forEach((run, i) => {
    doc.font(fontName(run.script, weight));
    const last = i === runs.length - 1;
    const opts: PDFKit.Mixins.TextOptions = { ...options, continued: !last };
    if (safe) opts.features = { ...SAFE_FEATURES } as unknown as PDFKit.Mixins.TextOptions['features'];
    if (i === 0 && x !== undefined && y !== undefined) doc.text(run.text, x, y, opts);
    else doc.text(run.text, opts);
  });
  return doc;
}

/** Text that is safe to draw: no control characters, single spaces. */
export const clean = (s: string | null | undefined) =>
  (s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
