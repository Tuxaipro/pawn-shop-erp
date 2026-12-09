/**
 * The shop lends only against gold and silver. Pledges are valued by metal weight and purity,
 * so electronics, vehicles, documents and other non-metal goods are not accepted anywhere in the app.
 * Pure: no database.
 */
import { AppError } from '../shared/errors.js';

export type Metal = 'gold' | 'silver';

/** "Gold" / "Silver" (any case, optionally followed by more words such as "Gold ornaments"). */
export function metalOfCategoryName(nameEn: string): Metal | null {
  const m = /^\s*(gold|silver)\b/i.exec(nameEn);
  return m ? (m[1].toLowerCase() as Metal) : null;
}

/** English words for goods that are not gold or silver ornaments (matched as whole words). */
const NON_METAL_EN = [
  'electronic', 'electronics', 'mobile', 'phone', 'phones', 'smartphone', 'cellphone', 'iphone',
  'laptop', 'laptops', 'computer', 'computers', 'tablet', 'tablets', 'ipad', 'television', // not "tv": "TV Ring" is a ring design
  'camera', 'cameras', 'fridge', 'refrigerator', 'appliance', 'appliances',
  'vehicle', 'vehicles', 'bike', 'bikes', 'motorbike', 'motorcycle', 'scooter', 'scooty', 'moped',
  'car', 'cars', 'truck', 'tractor', 'bicycle', 'auto rickshaw', 'two wheeler', 'four wheeler',
  'document', 'documents', 'deed', 'deeds', 'patta', 'certificate', 'certificates', 'passport',
  'rc book', 'land', 'property', 'cheque', 'bond', 'bonds', 'share', 'shares', 'policy',
];
/** The same in the Indian languages the app uses (matched anywhere in the name). */
const NON_METAL_LOCAL = [
  'மொபைல்', 'கைபேசி', 'தொலைபேசி', 'மடிக்கணினி', 'கணினி', 'தொலைக்காட்சி', 'வாகனம்', 'இருசக்கர', 'பைக்', 'கார்', 'பத்திரம்', 'ஆவணம்', 'சான்றிதழ்', 'நிலம்',
  'मोबाइल', 'फ़ोन', 'फोन', 'लैपटॉप', 'कंप्यूटर', 'वाहन', 'गाड़ी', 'दस्तावेज़', 'दस्तावेज', 'प्रमाणपत्र', 'ज़मीन',
  'ಮೊಬೈಲ್', 'ವಾಹನ', 'ದಾಖಲೆ', 'ಕಂಪ್ಯೂಟರ್',
  'മൊബൈൽ', 'വാഹനം', 'ആധാരം', 'രേഖ', 'കമ്പ്യൂട്ടർ',
  'మొబైల్', 'వాహనం', 'పత్రం', 'దస్తావేజు', 'కంప్యూటర్',
];

const EN_RE = new RegExp(`\\b(${NON_METAL_EN.map((w) => w.replace(/ /g, '\\s+')).join('|')})\\b`, 'i');

/** The non-metal word found in any of the names, or null. */
export function nonMetalWord(names: (string | null | undefined)[]): string | null {
  for (const n of names) {
    if (!n) continue;
    const en = EN_RE.exec(n);
    if (en) return en[1];
    const local = NON_METAL_LOCAL.find((w) => n.includes(w));
    if (local) return local;
  }
  return null;
}

const NOT_ACCEPTED = 'Only gold and silver can be pledged. Electronics, vehicles and documents are not accepted.';

/** A category must be Gold or Silver; renaming must keep the same metal. */
export function assertMetalCategory(nameEn: string, currentNameEn?: string) {
  const metal = metalOfCategoryName(nameEn);
  if (!metal) throw new AppError(422, 'METAL_ONLY', NOT_ACCEPTED);
  if (currentNameEn !== undefined) {
    const current = metalOfCategoryName(currentNameEn);
    if (current && current !== metal) {
      throw new AppError(422, 'METAL_CHANGE', 'A gold category cannot be renamed to silver or the other way round.');
    }
  }
  return metal;
}

/** Sub categories and items are ornaments: refuse names of non-metal goods. */
export function assertMetalItemNames(data: { nameEn: string; nameTa?: string; names?: Record<string, string | undefined> }) {
  const word = nonMetalWord([data.nameEn, data.nameTa, ...Object.values(data.names ?? {})]);
  if (word) throw new AppError(422, 'METAL_ONLY', `${NOT_ACCEPTED} ("${word}")`);
}
