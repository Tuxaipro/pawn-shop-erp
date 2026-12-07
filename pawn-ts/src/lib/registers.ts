/**
 * Statutory registers per state (pure config). The layouts follow the usual pawnbroker
 * registers; the exact prescribed form numbers and columns must be confirmed against each
 * state's Act and Rules with a local practitioner before a shop relies on them.
 */

export type StateCode = 'TN' | 'KL' | 'KA' | 'AP';
export type RegisterCode = 'pledge_register' | 'pawn_ticket' | 'notice_of_sale' | 'account_of_sale' | 'licence';
export type Lang = 'en' | 'ta' | 'ml' | 'kn' | 'te' | 'hi';

export interface Bilingual {
  en: string;
  local: string;
}

export interface RegisterColumn {
  key: string;
  label: Bilingual;
  /** Excel column width */
  width: number;
  kind?: 'text' | 'number' | 'money' | 'weight' | 'date';
}

export interface RegisterTemplate {
  state: StateCode;
  code: RegisterCode;
  /** Prescribed form number; null until confirmed */
  formNo: string | null;
  title: Bilingual;
  holds: string;
  period: 'daily' | 'per_loan' | 'per_auction' | 'yearly';
  columns: RegisterColumn[];
}

export const STATES: Record<StateCode, { name: string; lang: Lang; act: string; font: string }> = {
  TN: { name: 'Tamil Nadu', lang: 'ta', act: 'Tamil Nadu Pawnbrokers Act, 1943', font: 'Noto Sans Tamil' },
  KL: { name: 'Kerala', lang: 'ml', act: 'Kerala Money Lenders Act, 1958', font: 'Noto Sans Malayalam' },
  KA: { name: 'Karnataka', lang: 'kn', act: 'Karnataka Pawn Brokers Act, 1961', font: 'Noto Sans Kannada' },
  AP: { name: 'Andhra Pradesh', lang: 'te', act: 'Andhra Pradesh Pawnbrokers Act, 1943', font: 'Noto Sans Telugu' },
};

type L = Record<'ta' | 'ml' | 'kn' | 'te', string>;
const t = (en: string, l: L) => (state: StateCode): Bilingual => ({ en, local: l[STATES[state].lang as keyof L] });

const LABELS = {
  sl: t('Sl. no.', { ta: 'வ. எண்', ml: 'ക്രമ നം.', kn: 'ಕ್ರ. ಸಂ.', te: 'క్ర. సం.' }),
  receiptNo: t('Pledge / ticket no.', { ta: 'அடகு சீட்டு எண்', ml: 'പണയ രസീത് നം.', kn: 'ಅಡವು ಚೀಟಿ ಸಂ.', te: 'తాకట్టు చీటీ సం.' }),
  loanDate: t('Date of pledge', { ta: 'அடகு தேதி', ml: 'പണയ തീയതി', kn: 'ಅಡವು ದಿನಾಂಕ', te: 'తాకట్టు తేదీ' }),
  customerName: t('Name of pawner', { ta: 'அடகு வைத்தவர் பெயர்', ml: 'പണയം വെച്ചയാളുടെ പേര്', kn: 'ಅಡವಿಟ್ಟವರ ಹೆಸರು', te: 'తాకట్టు పెట్టినవారి పేరు' }),
  fatherName: t("Father's / husband's name", { ta: 'தந்தை / கணவர் பெயர்', ml: 'അച്ഛന്റെ / ഭർത്താവിന്റെ പേര്', kn: 'ತಂದೆ / ಪತಿಯ ಹೆಸರು', te: 'తండ్రి / భర్త పేరు' }),
  address: t('Address', { ta: 'முகவரி', ml: 'വിലാസം', kn: 'ವಿಳಾಸ', te: 'చిరునామా' }),
  articles: t('Description of articles', { ta: 'பொருட்களின் விவரம்', ml: 'വസ്തുക്കളുടെ വിവരണം', kn: 'ವಸ್ತುಗಳ ವಿವರ', te: 'వస్తువుల వివరణ' }),
  itemCount: t('No. of articles', { ta: 'பொருட்களின் எண்ணிக்கை', ml: 'എണ്ണം', kn: 'ವಸ್ತುಗಳ ಸಂಖ್ಯೆ', te: 'వస్తువుల సంఖ్య' }),
  grossWeight: t('Gross weight (g)', { ta: 'மொத்த எடை (கி)', ml: 'ആകെ തൂക്കം (ഗ്രാം)', kn: 'ಒಟ್ಟು ತೂಕ (ಗ್ರಾಂ)', te: 'మొత్తం బరువు (గ్రా)' }),
  netWeight: t('Net weight (g)', { ta: 'நிகர எடை (கி)', ml: 'നെറ്റ് തൂക്കം (ഗ്രാം)', kn: 'ನಿವ್ವಳ ತೂಕ (ಗ್ರಾಂ)', te: 'నికర బరువు (గ్రా)' }),
  loanAmount: t('Amount lent (₹)', { ta: 'கடன் தொகை (₹)', ml: 'വായ്പ തുക (₹)', kn: 'ಸಾಲದ ಮೊತ್ತ (₹)', te: 'రుణ మొత్తం (₹)' }),
  interestRate: t('Interest % per month', { ta: 'மாத வட்டி %', ml: 'പ്രതിമാസ പലിശ %', kn: 'ಮಾಸಿಕ ಬಡ್ಡಿ %', te: 'నెలసరి వడ్డీ %' }),
  redemptionDate: t('Date of redemption', { ta: 'மீட்ட தேதி', ml: 'തിരിച്ചെടുത്ത തീയതി', kn: 'ಬಿಡಿಸಿಕೊಂಡ ದಿನಾಂಕ', te: 'విడిపించిన తేదీ' }),
  amountPaid: t('Amount paid on redemption (₹)', { ta: 'மீட்கும்போது செலுத்திய தொகை (₹)', ml: 'തിരിച്ചെടുക്കുമ്പോൾ അടച്ച തുക (₹)', kn: 'ಬಿಡಿಸುವಾಗ ಪಾವತಿಸಿದ ಮೊತ್ತ (₹)', te: 'విడిపించినప్పుడు చెల్లించిన మొత్తం (₹)' }),
  remarks: t('Remarks', { ta: 'குறிப்பு', ml: 'കുറിപ്പ്', kn: 'ಷರಾ', te: 'వ్యాఖ్యలు' }),
  amountDue: t('Amount due (₹)', { ta: 'செலுத்த வேண்டிய தொகை (₹)', ml: 'അടയ്ക്കേണ്ട തുക (₹)', kn: 'ಬಾಕಿ ಮೊತ್ತ (₹)', te: 'బాకీ మొత్తం (₹)' }),
  auctionDate: t('Date of sale', { ta: 'ஏல தேதி', ml: 'ലേല തീയതി', kn: 'ಹರಾಜು ದಿನಾಂಕ', te: 'వేలం తేదీ' }),
  lastDate: t('Last date to redeem', { ta: 'மீட்க கடைசி நாள்', ml: 'തിരിച്ചെടുക്കാനുള്ള അവസാന തീയതി', kn: 'ಬಿಡಿಸಲು ಕೊನೆಯ ದಿನಾಂಕ', te: 'విడిపించడానికి చివరి తేదీ' }),
  noticeDate: t('Date of notice', { ta: 'அறிவிப்பு தேதி', ml: 'നോട്ടീസ് തീയതി', kn: 'ನೋಟಿಸ್ ದಿನಾಂಕ', te: 'నోటీసు తేదీ' }),
  buyer: t('Name of buyer', { ta: 'வாங்கியவர் பெயர்', ml: 'വാങ്ങിയയാളുടെ പേര്', kn: 'ಖರೀದಿದಾರರ ಹೆಸರು', te: 'కొనుగోలుదారు పేరు' }),
  saleAmount: t('Sale amount (₹)', { ta: 'விற்பனைத் தொகை (₹)', ml: 'വിൽപ്പന തുക (₹)', kn: 'ಮಾರಾಟ ಮೊತ್ತ (₹)', te: 'అమ్మకపు మొత్తం (₹)' }),
  principal: t('Principal due (₹)', { ta: 'அசல் (₹)', ml: 'മുതൽ (₹)', kn: 'ಅಸಲು (₹)', te: 'అసలు (₹)' }),
  interest: t('Interest due (₹)', { ta: 'வட்டி (₹)', ml: 'പലിശ (₹)', kn: 'ಬಡ್ಡಿ (₹)', te: 'వడ్డీ (₹)' }),
  charges: t('Charges of sale (₹)', { ta: 'விற்பனைச் செலவு (₹)', ml: 'വിൽപ്പന ചെലവ് (₹)', kn: 'ಮಾರಾಟ ವೆಚ್ಚ (₹)', te: 'అమ్మకపు ఖర్చులు (₹)' }),
  surplus: t('Surplus to pawner (₹)', { ta: 'உரிமையாளருக்கு மீதி (₹)', ml: 'ഉടമയ്ക്ക് മിച്ചം (₹)', kn: 'ಮಾಲೀಕರಿಗೆ ಹೆಚ್ಚುವರಿ (₹)', te: 'యజమానికి మిగులు (₹)' }),
  shortfall: t('Shortfall (₹)', { ta: 'பற்றாக்குறை (₹)', ml: 'കുറവ് (₹)', kn: 'ಕೊರತೆ (₹)', te: 'లోటు (₹)' }),
} as const;

type LabelKey = keyof typeof LABELS;

function cols(state: StateCode, spec: [LabelKey, number, RegisterColumn['kind']?][]): RegisterColumn[] {
  return spec.map(([key, width, kind]) => ({ key, label: LABELS[key](state), width, kind: kind ?? 'text' }));
}

const TITLES: Record<RegisterCode, (s: StateCode) => Bilingual> = {
  pledge_register: t('Pledge register', { ta: 'அடகுப் பதிவேடு', ml: 'പണയ രജിസ്റ്റർ', kn: 'ಅಡವು ರಿಜಿಸ್ಟರ್', te: 'తాకట్టు రిజిస్టర్' }),
  pawn_ticket: t('Pawn ticket', { ta: 'அடகுச் சீட்டு', ml: 'പണയ രസീത്', kn: 'ಅಡವು ಚೀಟಿ', te: 'తాకట్టు చీటీ' }),
  notice_of_sale: t('Notice of sale', { ta: 'விற்பனை அறிவிப்பு', ml: 'വിൽപ്പന നോട്ടീസ്', kn: 'ಮಾರಾಟ ನೋಟಿಸ್', te: 'అమ్మకపు నోటీసు' }),
  account_of_sale: t('Account of sale', { ta: 'விற்பனைக் கணக்கு', ml: 'വിൽപ്പന കണക്ക്', kn: 'ಮಾರಾಟದ ಲೆಕ್ಕ', te: 'అమ్మకపు లెక్క' }),
  licence: t('Pawnbroker licence', { ta: 'அடகு வணிக உரிமம்', ml: 'പണയ ലൈസൻസ്', kn: 'ಅಡವು ಪರವಾನಗಿ', te: 'తాకట్టు లైసెన్సు' }),
};

export function templatesFor(state: StateCode): RegisterTemplate[] {
  return [
    {
      state,
      code: 'pledge_register',
      formNo: null,
      title: TITLES.pledge_register(state),
      holds: 'Every pledge with items, weights and amount',
      period: 'daily',
      columns: cols(state, [
        ['sl', 6, 'number'],
        ['receiptNo', 10, 'number'],
        ['loanDate', 12, 'date'],
        ['customerName', 22],
        ['fatherName', 20],
        ['address', 30],
        ['articles', 30],
        ['itemCount', 8, 'number'],
        ['grossWeight', 10, 'weight'],
        ['netWeight', 10, 'weight'],
        ['loanAmount', 12, 'money'],
        ['interestRate', 8, 'number'],
        ['redemptionDate', 12, 'date'],
        ['amountPaid', 12, 'money'],
        ['remarks', 16],
      ]),
    },
    {
      state,
      code: 'pawn_ticket',
      formNo: null,
      title: TITLES.pawn_ticket(state),
      holds: 'Format printed for the customer',
      period: 'per_loan',
      columns: [],
    },
    {
      state,
      code: 'notice_of_sale',
      formNo: null,
      title: TITLES.notice_of_sale(state),
      holds: 'Notice before auction',
      period: 'per_loan',
      columns: cols(state, [
        ['receiptNo', 10, 'number'],
        ['loanDate', 12, 'date'],
        ['customerName', 22],
        ['address', 30],
        ['articles', 30],
        ['netWeight', 10, 'weight'],
        ['amountDue', 12, 'money'],
        ['noticeDate', 12, 'date'],
        ['lastDate', 12, 'date'],
        ['auctionDate', 12, 'date'],
      ]),
    },
    {
      state,
      code: 'account_of_sale',
      formNo: null,
      title: TITLES.account_of_sale(state),
      holds: 'Sale amount and surplus or shortfall',
      period: 'per_auction',
      columns: cols(state, [
        ['receiptNo', 10, 'number'],
        ['customerName', 22],
        ['articles', 26],
        ['netWeight', 10, 'weight'],
        ['auctionDate', 12, 'date'],
        ['buyer', 20],
        ['saleAmount', 12, 'money'],
        ['principal', 12, 'money'],
        ['interest', 12, 'money'],
        ['charges', 12, 'money'],
        ['surplus', 12, 'money'],
        ['shortfall', 12, 'money'],
      ]),
    },
    {
      state,
      code: 'licence',
      formNo: null,
      title: TITLES.licence(state),
      holds: 'Licence number and renewal date',
      period: 'yearly',
      columns: [],
    },
  ];
}

export function templateFor(state: StateCode, code: RegisterCode): RegisterTemplate {
  const tpl = templatesFor(state).find((x) => x.code === code);
  if (!tpl) throw new Error(`No template ${code} for ${state}`);
  return tpl;
}

/** Days until the licence expires (negative = expired); null when not recorded. */
export function licenceDaysLeft(expiry: Date | null, today: Date = new Date()): number | null {
  if (!expiry) return null;
  const a = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const b = Date.UTC(expiry.getUTCFullYear(), expiry.getUTCMonth(), expiry.getUTCDate());
  return Math.round((b - a) / 86400000);
}

/** Dashboard reminder 60 days ahead. */
export const LICENCE_REMINDER_DAYS = 60;
