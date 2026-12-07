/**
 * Amount in words in Hindi, Tamil, Malayalam, Kannada and Telugu (Indian grouping: crore,
 * lakh, thousand, hundred), for the printed pawn ticket in the receipt language.
 *
 * Hindi uses its full 1–99 word list. The South Indian languages are built from units, tens
 * and the joining forms (e.g. Tamil இருபத்து, Malayalam ഇരുപത്തി) written with spaces, the
 * plain style used on printed forms. Have a native speaker check before relying on it.
 */
import { amountInWords } from './amountInWords';

type Lang = 'hi' | 'ta' | 'ml' | 'kn' | 'te';

interface Spec {
  below100(n: number): string;
  /** h = 1..9; joined = more words follow */
  hundreds(h: number, joined: boolean): string;
  /** count >= 1 already in words via below100/convert; joined = more words follow */
  thousand(count: number, words: string, joined: boolean): string;
  lakh(count: number, words: string, joined: boolean): string;
  crore(count: number, words: string, joined: boolean): string;
  rupees: string;
  paise: string;
  and: string;
  only: string;
  /** "one" before a noun (ஒரு ரூபாய், not ஒன்று ரூபாய்) */
  oneAttr: string;
  /** Telugu: the last number word takes its joining form before "rupees" (ఐదు వందల రూపాయలు) */
  joinBeforeNoun?: boolean;
}

// ─── Hindi ───────────────────────────────────────────────────────────────────
const HI = [
  '', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस',
  'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस', 'बीस',
  'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस', 'तीस',
  'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस', 'चालीस',
  'इकतालीस', 'बयालीस', 'तैंतालीस', 'चवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास', 'पचास',
  'इक्यावन', 'बावन', 'तिरपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ', 'साठ',
  'इकसठ', 'बासठ', 'तिरसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर', 'सत्तर',
  'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उन्यासी', 'अस्सी',
  'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी', 'नब्बे',
  'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पंचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे',
];

const hi: Spec = {
  below100: (n) => HI[n]!,
  hundreds: (h) => `${HI[h]} सौ`,
  thousand: (_c, w) => `${w} हज़ार`,
  lakh: (_c, w) => `${w} लाख`,
  crore: (_c, w) => `${w} करोड़`,
  rupees: 'रुपये',
  paise: 'पैसे',
  and: 'और',
  only: 'मात्र',
  oneAttr: 'एक',
};

/** Units 1–19, tens 20–90 (alone and joining form) → 1–99. */
function fromParts(units: string[], tens: string[], tensJoin: string[]) {
  return (n: number) => {
    if (n < 20) return units[n]!;
    const t = Math.floor(n / 10);
    const u = n % 10;
    return u ? `${tensJoin[t]} ${units[u]}` : tens[t]!;
  };
}

// ─── Tamil ───────────────────────────────────────────────────────────────────
const TA_U = ['', 'ஒன்று', 'இரண்டு', 'மூன்று', 'நான்கு', 'ஐந்து', 'ஆறு', 'ஏழு', 'எட்டு', 'ஒன்பது', 'பத்து',
  'பதினொன்று', 'பன்னிரண்டு', 'பதின்மூன்று', 'பதினான்கு', 'பதினைந்து', 'பதினாறு', 'பதினேழு', 'பதினெட்டு', 'பத்தொன்பது'];
const TA_T = ['', '', 'இருபது', 'முப்பது', 'நாற்பது', 'ஐம்பது', 'அறுபது', 'எழுபது', 'எண்பது', 'தொண்ணூறு'];
const TA_TJ = ['', '', 'இருபத்து', 'முப்பத்து', 'நாற்பத்து', 'ஐம்பத்து', 'அறுபத்து', 'எழுபத்து', 'எண்பத்து', 'தொண்ணூற்று'];
const TA_H = ['', 'நூறு', 'இருநூறு', 'முந்நூறு', 'நானூறு', 'ஐநூறு', 'அறுநூறு', 'எழுநூறு', 'எண்ணூறு', 'தொள்ளாயிரம்'];
const TA_HJ = ['', 'நூற்று', 'இருநூற்று', 'முந்நூற்று', 'நானூற்று', 'ஐநூற்று', 'அறுநூற்று', 'எழுநூற்று', 'எண்ணூற்று', 'தொள்ளாயிரத்து'];

const ta: Spec = {
  below100: fromParts(TA_U, TA_T, TA_TJ),
  hundreds: (h, j) => (j ? TA_HJ[h]! : TA_H[h]!),
  thousand: (c, w, j) => `${c === 1 ? '' : `${w} `}${j ? 'ஆயிரத்து' : 'ஆயிரம்'}`,
  lakh: (c, w, j) => `${c === 1 ? 'ஒரு' : w} ${j ? 'லட்சத்து' : 'லட்சம்'}`,
  crore: (c, w, j) => `${c === 1 ? 'ஒரு' : w} ${j ? 'கோடியே' : 'கோடி'}`,
  rupees: 'ரூபாய்',
  paise: 'பைசா',
  and: 'மற்றும்',
  only: 'மட்டும்',
  oneAttr: 'ஒரு',
};

// ─── Malayalam ───────────────────────────────────────────────────────────────
const ML_U = ['', 'ഒന്ന്', 'രണ്ട്', 'മൂന്ന്', 'നാല്', 'അഞ്ച്', 'ആറ്', 'ഏഴ്', 'എട്ട്', 'ഒമ്പത്', 'പത്ത്',
  'പതിനൊന്ന്', 'പന്ത്രണ്ട്', 'പതിമൂന്ന്', 'പതിനാല്', 'പതിനഞ്ച്', 'പതിനാറ്', 'പതിനേഴ്', 'പതിനെട്ട്', 'പത്തൊമ്പത്'];
const ML_T = ['', '', 'ഇരുപത്', 'മുപ്പത്', 'നാൽപ്പത്', 'അമ്പത്', 'അറുപത്', 'എഴുപത്', 'എൺപത്', 'തൊണ്ണൂറ്'];
const ML_TJ = ['', '', 'ഇരുപത്തി', 'മുപ്പത്തി', 'നാൽപ്പത്തി', 'അമ്പത്തി', 'അറുപത്തി', 'എഴുപത്തി', 'എൺപത്തി', 'തൊണ്ണൂറ്റി'];
const ML_H = ['', 'നൂറ്', 'ഇരുനൂറ്', 'മുന്നൂറ്', 'നാനൂറ്', 'അഞ്ഞൂറ്', 'അറുനൂറ്', 'എഴുനൂറ്', 'എണ്ണൂറ്', 'തൊള്ളായിരം'];
const ML_HJ = ['', 'നൂറ്റി', 'ഇരുനൂറ്റി', 'മുന്നൂറ്റി', 'നാനൂറ്റി', 'അഞ്ഞൂറ്റി', 'അറുനൂറ്റി', 'എഴുനൂറ്റി', 'എണ്ണൂറ്റി', 'തൊള്ളായിരത്തി'];

const ml: Spec = {
  below100: fromParts(ML_U, ML_T, ML_TJ),
  hundreds: (h, j) => (j ? ML_HJ[h]! : ML_H[h]!),
  thousand: (c, w, j) => `${c === 1 ? '' : `${w} `}${j ? 'ആയിരത്തി' : 'ആയിരം'}`,
  lakh: (c, w, j) => `${c === 1 ? 'ഒരു' : w} ${j ? 'ലക്ഷത്തി' : 'ലക്ഷം'}`,
  crore: (c, w) => `${c === 1 ? 'ഒരു' : w} കോടി`,
  rupees: 'രൂപ',
  paise: 'പൈസ',
  and: '',
  only: 'മാത്രം',
  oneAttr: 'ഒരു',
};

// ─── Kannada ─────────────────────────────────────────────────────────────────
const KN_U = ['', 'ಒಂದು', 'ಎರಡು', 'ಮೂರು', 'ನಾಲ್ಕು', 'ಐದು', 'ಆರು', 'ಏಳು', 'ಎಂಟು', 'ಒಂಬತ್ತು', 'ಹತ್ತು',
  'ಹನ್ನೊಂದು', 'ಹನ್ನೆರಡು', 'ಹದಿಮೂರು', 'ಹದಿನಾಲ್ಕು', 'ಹದಿನೈದು', 'ಹದಿನಾರು', 'ಹದಿನೇಳು', 'ಹದಿನೆಂಟು', 'ಹತ್ತೊಂಬತ್ತು'];
const KN_T = ['', '', 'ಇಪ್ಪತ್ತು', 'ಮೂವತ್ತು', 'ನಲವತ್ತು', 'ಐವತ್ತು', 'ಅರವತ್ತು', 'ಎಪ್ಪತ್ತು', 'ಎಂಬತ್ತು', 'ತೊಂಬತ್ತು'];
const KN_H = ['', 'ನೂರು', 'ಇನ್ನೂರು', 'ಮುನ್ನೂರು', 'ನಾನ್ನೂರು', 'ಐನೂರು', 'ಆರುನೂರು', 'ಏಳುನೂರು', 'ಎಂಟುನೂರು', 'ಒಂಬೈನೂರು'];
const KN_HJ = ['', 'ನೂರ', 'ಇನ್ನೂರ', 'ಮುನ್ನೂರ', 'ನಾನ್ನೂರ', 'ಐನೂರ', 'ಆರುನೂರ', 'ಏಳುನೂರ', 'ಎಂಟುನೂರ', 'ಒಂಬೈನೂರ'];

const kn: Spec = {
  below100: fromParts(KN_U, KN_T, KN_T),
  hundreds: (h, j) => (j ? KN_HJ[h]! : KN_H[h]!),
  thousand: (c, w) => `${c === 1 ? 'ಒಂದು' : w} ಸಾವಿರ`,
  lakh: (c, w) => `${c === 1 ? 'ಒಂದು' : w} ಲಕ್ಷ`,
  crore: (c, w) => `${c === 1 ? 'ಒಂದು' : w} ಕೋಟಿ`,
  rupees: 'ರೂಪಾಯಿ',
  paise: 'ಪೈಸೆ',
  and: 'ಮತ್ತು',
  only: 'ಮಾತ್ರ',
  oneAttr: 'ಒಂದು',
};

// ─── Telugu ──────────────────────────────────────────────────────────────────
const TE_U = ['', 'ఒకటి', 'రెండు', 'మూడు', 'నాలుగు', 'ఐదు', 'ఆరు', 'ఏడు', 'ఎనిమిది', 'తొమ్మిది', 'పది',
  'పదకొండు', 'పన్నెండు', 'పదమూడు', 'పద్నాలుగు', 'పదిహేను', 'పదహారు', 'పదిహేడు', 'పద్దెనిమిది', 'పందొమ్మిది'];
const TE_T = ['', '', 'ఇరవై', 'ముప్పై', 'నలభై', 'యాభై', 'అరవై', 'డెబ్బై', 'ఎనభై', 'తొంభై'];

const te: Spec = {
  below100: fromParts(TE_U, TE_T, TE_T),
  hundreds: (h, j) => (h === 1 ? 'వంద' : `${TE_U[h]} ${j ? 'వందల' : 'వందలు'}`),
  thousand: (c, w, j) => (c === 1 ? 'వెయ్యి' : `${w} ${j ? 'వేల' : 'వేలు'}`),
  lakh: (c, w, j) => (c === 1 ? 'ఒక లక్ష' : `${w} ${j ? 'లక్షల' : 'లక్షలు'}`),
  crore: (c, w, j) => (c === 1 ? 'ఒక కోటి' : `${w} ${j ? 'కోట్ల' : 'కోట్లు'}`),
  rupees: 'రూపాయలు',
  paise: 'పైసలు',
  and: 'మరియు',
  only: 'మాత్రమే',
  oneAttr: 'ఒక',
  joinBeforeNoun: true,
};

const SPECS: Record<Lang, Spec> = { hi, ta, ml, kn, te };

function below1000(n: number, s: Spec, joined: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(s.hundreds(h, r > 0 || joined));
  if (r) parts.push(s.below100(r));
  return parts.join(' ');
}

function convert(n: number, s: Spec, joined = false): string {
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (crore) parts.push(s.crore(crore, convert(crore, s), lakh + thousand + rest > 0 || joined));
  if (lakh) parts.push(s.lakh(lakh, s.below100(lakh), thousand + rest > 0 || joined));
  if (thousand) parts.push(s.thousand(thousand, s.below100(thousand), rest > 0 || joined));
  if (rest) parts.push(below1000(rest, s, joined));
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export const INDIC_WORD_LANGUAGES: readonly string[] = ['hi', 'ta', 'ml', 'kn', 'te'];

/** Amount in words in the given language; English for anything else. */
export function amountInWordsIn(amount: number, lang: string): string {
  const s = SPECS[lang.slice(0, 2) as Lang];
  if (!s) return amountInWords(amount);
  const rounded = Math.round(amount * 100) / 100;
  if (rounded <= 0) return '';
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);
  const words = rupees === 1 ? s.oneAttr : convert(rupees, s, !!s.joinBeforeNoun);
  const r = rupees ? `${words} ${s.rupees}` : '';
  const p = paise ? `${s.below100(paise)} ${s.paise}` : '';
  return [r, r && p ? s.and : '', p, s.only].filter(Boolean).join(' ');
}
