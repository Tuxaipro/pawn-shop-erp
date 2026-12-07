/**
 * Default WhatsApp templates. Each shop gets a copy; the owner (or Cyberzio for the shared
 * number) submits them in WhatsApp Manager under `waTemplateName` and marks them approved.
 * Every message starts with the shop name so the customer knows who is writing.
 *
 * Body text here is the preview shown in the app; Meta sends the approved template text with
 * the parameters in `paramOrder` ({{1}}, {{2}}, ...).
 */
export interface TemplateDefinition {
  key: string;
  waTemplateName: string;
  waCategory: 'utility' | 'authentication';
  paramOrder: string[];
  bodyEn: string;
  bodyTa: string;
  /** Malayalam, Kannada, Telugu, Hindi. Machine-assisted drafts: have a native speaker check before Meta approval. */
  bodies?: Partial<Record<'ml' | 'kn' | 'te' | 'hi', string>>;
}

export const DEFAULT_TEMPLATES: TemplateDefinition[] = [
  {
    key: 'loan_created',
    waTemplateName: 'pawn_loan_created',
    waCategory: 'utility',
    paramOrder: ['shop_name', 'receipt_no', 'amount', 'weight', 'due_date'],
    bodyEn:
      '{shop_name}: Loan {receipt_no} of ₹{amount} recorded against {weight} g. Renewal date: {due_date}. Keep your receipt safe.',
    bodyTa:
      '{shop_name}: ரசீது {receipt_no} – ₹{amount} கடன், {weight} கிராம் அடமானம். புதுப்பிக்கும் நாள்: {due_date}.',
    bodies: {
      "ml": "{shop_name}: രസീത് {receipt_no} – ₹{amount} വായ്പ, {weight} ഗ്രാം പണയം. പുതുക്കേണ്ട തീയതി: {due_date}. രസീത് സൂക്ഷിക്കുക.",
      "kn": "{shop_name}: ರಸೀದಿ {receipt_no} – ₹{amount} ಸಾಲ, {weight} ಗ್ರಾಂ ಅಡವು. ನವೀಕರಣ ದಿನಾಂಕ: {due_date}. ರಸೀದಿಯನ್ನು ಜೋಪಾನವಾಗಿಡಿ.",
      "te": "{shop_name}: రసీదు {receipt_no} – ₹{amount} రుణం, {weight} గ్రాముల తాకట్టు. పునరుద్ధరణ తేదీ: {due_date}. రసీదును జాగ్రత్తగా ఉంచండి.",
      "hi": "{shop_name}: रसीद {receipt_no} – ₹{amount} का ऋण, {weight} ग्राम गिरवी। नवीनीकरण तिथि: {due_date}। अपनी रसीद संभाल कर रखें।"
    },
  },
  {
    key: 'interest_due',
    waTemplateName: 'pawn_interest_due',
    waCategory: 'utility',
    paramOrder: ['shop_name', 'receipt_no', 'due_date', 'amount'],
    bodyEn: '{shop_name}: Loan {receipt_no} is due on {due_date}. Amount payable today: ₹{amount}.',
    bodyTa: '{shop_name}: ரசீது {receipt_no} {due_date} அன்று முடிகிறது. இன்று செலுத்த வேண்டியது: ₹{amount}.',
    bodies: {
      "ml": "{shop_name}: രസീത് {receipt_no} {due_date}-ന് അവസാനിക്കുന്നു. ഇന്ന് അടയ്‌ക്കേണ്ട തുക: ₹{amount}.",
      "kn": "{shop_name}: ರಸೀದಿ {receipt_no} {due_date} ರಂದು ಮುಗಿಯುತ್ತದೆ. ಇಂದು ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ: ₹{amount}.",
      "te": "{shop_name}: రసీదు {receipt_no} గడువు {due_date}. ఈరోజు చెల్లించాల్సిన మొత్తం: ₹{amount}.",
      "hi": "{shop_name}: रसीद {receipt_no} की नियत तिथि {due_date} है। आज देय राशि: ₹{amount}।"
    },
  },
  {
    // Same reminder with a link to pay or check the loan on the customer portal. Used instead of
    // interest_due when the shop's plan has the portal.
    key: 'interest_due_link',
    waTemplateName: 'pawn_interest_due_link',
    waCategory: 'utility',
    paramOrder: ['shop_name', 'receipt_no', 'due_date', 'amount', 'portal_link'],
    bodyEn: '{shop_name}: Loan {receipt_no} is due on {due_date}. Amount payable today: ₹{amount}. See or pay your loan: {portal_link}',
    bodyTa: '{shop_name}: ரசீது {receipt_no} {due_date} அன்று முடிகிறது. இன்று செலுத்த வேண்டியது: ₹{amount}. உங்கள் கடனைப் பார்க்க அல்லது செலுத்த: {portal_link}',
    bodies: {
      "ml": "{shop_name}: രസീത് {receipt_no} {due_date}-ന് അവസാനിക്കുന്നു. ഇന്ന് അടയ്‌ക്കേണ്ട തുക: ₹{amount}. വായ്പ കാണാനോ അടയ്ക്കാനോ: {portal_link}",
      "kn": "{shop_name}: ರಸೀದಿ {receipt_no} {due_date} ರಂದು ಮುಗಿಯುತ್ತದೆ. ಇಂದು ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ: ₹{amount}. ಸಾಲ ನೋಡಲು ಅಥವಾ ಪಾವತಿಸಲು: {portal_link}",
      "te": "{shop_name}: రసీదు {receipt_no} గడువు {due_date}. ఈరోజు చెల్లించాల్సిన మొత్తం: ₹{amount}. రుణం చూడటానికి లేదా చెల్లించడానికి: {portal_link}",
      "hi": "{shop_name}: रसीद {receipt_no} की नियत तिथि {due_date} है। आज देय राशि: ₹{amount}। ऋण देखने या भुगतान के लिए: {portal_link}"
    },
  },
  {
    key: 'payment_received',
    waTemplateName: 'pawn_payment_received',
    waCategory: 'utility',
    paramOrder: ['shop_name', 'receipt_no', 'amount', 'balance'],
    bodyEn: '{shop_name}: Received ₹{amount} for loan {receipt_no}. Balance payable today: ₹{balance}. Thank you.',
    bodyTa: '{shop_name}: ரசீது {receipt_no}க்கு ₹{amount} பெறப்பட்டது. இன்றைய நிலுவை: ₹{balance}. நன்றி.',
    bodies: {
      "ml": "{shop_name}: രസീത് {receipt_no}-ന് ₹{amount} ലഭിച്ചു. ഇന്നത്തെ ബാക്കി: ₹{balance}. നന്ദി.",
      "kn": "{shop_name}: ರಸೀದಿ {receipt_no}ಕ್ಕೆ ₹{amount} ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ಇಂದಿನ ಬಾಕಿ: ₹{balance}. ಧನ್ಯವಾದಗಳು.",
      "te": "{shop_name}: రసీదు {receipt_no}కు ₹{amount} అందింది. ఈరోజు బాకీ: ₹{balance}. ధన్యవాదాలు.",
      "hi": "{shop_name}: रसीद {receipt_no} के लिए ₹{amount} प्राप्त हुए। आज की शेष राशि: ₹{balance}। धन्यवाद।"
    },
  },
  {
    key: 'loan_closed',
    waTemplateName: 'pawn_loan_closed',
    waCategory: 'utility',
    paramOrder: ['shop_name', 'receipt_no', 'date'],
    bodyEn: '{shop_name}: Loan {receipt_no} was closed on {date}. Thank you.',
    bodyTa: '{shop_name}: ரசீது {receipt_no} {date} அன்று முடிக்கப்பட்டது. நன்றி.',
    bodies: {
      "ml": "{shop_name}: രസീത് {receipt_no} {date}-ന് അവസാനിപ്പിച്ചു. നന്ദി.",
      "kn": "{shop_name}: ರಸೀದಿ {receipt_no} ಅನ್ನು {date} ರಂದು ಮುಕ್ತಾಯಗೊಳಿಸಲಾಗಿದೆ. ಧನ್ಯವಾದಗಳು.",
      "te": "{shop_name}: రసీదు {receipt_no} {date}న ముగించబడింది. ధన్యవాదాలు.",
      "hi": "{shop_name}: रसीद {receipt_no} {date} को बंद की गई। धन्यवाद।"
    },
  },
  {
    key: 'margin_alert',
    waTemplateName: 'pawn_margin_alert',
    waCategory: 'utility',
    paramOrder: ['shop_name', 'receipt_no', 'ltv_percent'],
    bodyEn:
      '{shop_name}: Loan {receipt_no} has reached {ltv_percent}% of the gold value. Please pay part of the amount or add security.',
    bodyTa:
      '{shop_name}: ரசீது {receipt_no} தங்க மதிப்பின் {ltv_percent}% ஐ எட்டியுள்ளது. பகுதி தொகை செலுத்தவும்.',
    bodies: {
      "ml": "{shop_name}: രസീത് {receipt_no} സ്വർണ മൂല്യത്തിന്റെ {ltv_percent}% എത്തി. ഭാഗിക തുക അടയ്ക്കുക.",
      "kn": "{shop_name}: ರಸೀದಿ {receipt_no} ಚಿನ್ನದ ಮೌಲ್ಯದ {ltv_percent}% ತಲುಪಿದೆ. ಭಾಗಶಃ ಮೊತ್ತ ಪಾವತಿಸಿ.",
      "te": "{shop_name}: రసీదు {receipt_no} బంగారం విలువలో {ltv_percent}% చేరింది. కొంత మొత్తం చెల్లించండి.",
      "hi": "{shop_name}: रसीद {receipt_no} सोने के मूल्य के {ltv_percent}% तक पहुँच गई है। कृपया कुछ राशि जमा करें।"
    },
  },
  {
    key: 'auction_notice',
    waTemplateName: 'pawn_auction_notice',
    waCategory: 'utility',
    paramOrder: ['shop_name', 'receipt_no', 'auction_date', 'amount', 'redemption_date'],
    bodyEn:
      '{shop_name}: Loan {receipt_no} is due for auction on {auction_date}. Pay ₹{amount} before {redemption_date} to redeem. A written notice is also sent.',
    bodyTa:
      '{shop_name}: ரசீது {receipt_no} {auction_date} அன்று ஏலம். {redemption_date}க்கு முன் ₹{amount} செலுத்தி மீட்கவும்.',
    bodies: {
      "ml": "{shop_name}: രസീത് {receipt_no} {auction_date}-ന് ലേലം. {redemption_date}-ന് മുമ്പ് ₹{amount} അടച്ച് തിരിച്ചെടുക്കുക.",
      "kn": "{shop_name}: ರಸೀದಿ {receipt_no} {auction_date} ರಂದು ಹರಾಜು. {redemption_date} ಮೊದಲು ₹{amount} ಪಾವತಿಸಿ ಬಿಡಿಸಿಕೊಳ್ಳಿ.",
      "te": "{shop_name}: రసీదు {receipt_no} {auction_date}న వేలం. {redemption_date} లోపు ₹{amount} చెల్లించి విడిపించుకోండి.",
      "hi": "{shop_name}: रसीद {receipt_no} की नीलामी {auction_date} को है। {redemption_date} से पहले ₹{amount} देकर छुड़ा लें।"
    },
  },
  {
    key: 'auction_refund',
    waTemplateName: 'pawn_auction_refund',
    waCategory: 'utility',
    paramOrder: ['shop_name', 'receipt_no', 'sale_amount', 'refund_amount'],
    bodyEn:
      '{shop_name}: Loan {receipt_no} was auctioned for ₹{sale_amount}. ₹{refund_amount} is due to you; please visit the branch.',
    bodyTa:
      '{shop_name}: ரசீது {receipt_no} ₹{sale_amount}க்கு ஏலம். உங்களுக்கு ₹{refund_amount} திருப்பித் தர வேண்டும்.',
    bodies: {
      "ml": "{shop_name}: രസീത് {receipt_no} ₹{sale_amount}-ന് ലേലം ചെയ്തു. നിങ്ങൾക്ക് ₹{refund_amount} തിരികെ ലഭിക്കും; ശാഖയിൽ വരിക.",
      "kn": "{shop_name}: ರಸೀದಿ {receipt_no} ₹{sale_amount}ಕ್ಕೆ ಹರಾಜಾಗಿದೆ. ನಿಮಗೆ ₹{refund_amount} ಹಿಂದಿರುಗಿಸಬೇಕು; ಶಾಖೆಗೆ ಬನ್ನಿ.",
      "te": "{shop_name}: రసీదు {receipt_no} ₹{sale_amount}కు వేలం వేయబడింది. మీకు ₹{refund_amount} తిరిగి రావాలి; శాఖకు రండి.",
      "hi": "{shop_name}: रसीद {receipt_no} ₹{sale_amount} में नीलाम हुई। आपको ₹{refund_amount} लौटाए जाने हैं; कृपया शाखा आएँ।"
    },
  },
  {
    key: 'portal_otp',
    waTemplateName: 'pawn_portal_otp',
    waCategory: 'authentication',
    paramOrder: ['code'],
    bodyEn: '{code} is your verification code. For your security, do not share this code.',
    bodyTa: '{code} உங்கள் சரிபார்ப்புக் குறியீடு. பாதுகாப்புக்காக இதை யாருடனும் பகிர வேண்டாம்.',
    bodies: {
      "ml": "{code} ആണ് നിങ്ങളുടെ സ്ഥിരീകരണ കോഡ്. സുരക്ഷയ്ക്കായി ഇത് ആരുമായും പങ്കിടരുത്.",
      "kn": "{code} ನಿಮ್ಮ ಪರಿಶೀಲನಾ ಕೋಡ್. ಸುರಕ್ಷತೆಗಾಗಿ ಇದನ್ನು ಯಾರೊಂದಿಗೂ ಹಂಚಿಕೊಳ್ಳಬೇಡಿ.",
      "te": "{code} మీ ధృవీకరణ కోడ్. భద్రత కోసం దీన్ని ఎవరితోనూ పంచుకోవద్దు.",
      "hi": "{code} आपका सत्यापन कोड है। सुरक्षा के लिए इसे किसी से साझा न करें।"
    },
  },
  {
    key: 'vault_release_ok',
    waTemplateName: 'pawn_vault_release_ok',
    waCategory: 'utility',
    paramOrder: ['shop_name', 'packet', 'receipt_no', 'staff', 'id_check'],
    bodyEn:
      '{shop_name}: {staff} wants to release packet {packet} (receipt {receipt_no}). ID checked: {id_check}. Open Approvals in the app to allow it.',
    bodyTa:
      '{shop_name}: {staff} பொட்டலம் {packet} (ரசீது {receipt_no}) விடுவிக்க அனுமதி கேட்கிறார். அடையாளச் சான்று: {id_check}. செயலியில் ஒப்புதல்கள் பக்கத்தில் அனுமதிக்கவும்.',
  },
];

/** The body in the customer's language: other languages, then Tamil, then English. */
export function pickTemplateBody(t: { bodyEn: string; bodyTa: string; bodies?: unknown }, lang: string | null | undefined): string {
  const l = (lang ?? 'en').slice(0, 2);
  if (l === 'ta') return t.bodyTa || t.bodyEn;
  if (l !== 'en' && t.bodies && typeof t.bodies === 'object') {
    const v = (t.bodies as Record<string, unknown>)[l];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return t.bodyEn;
}

export function renderTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? `{${key}}`));
}

/** WhatsApp language codes for the app's languages. */
export const WA_LANGUAGE: Record<string, string> = {
  en: 'en',
  ta: 'ta',
  ml: 'ml',
  kn: 'kn',
  te: 'te',
  hi: 'hi',
};

/** Languages the templates are approved in (WA_TEMPLATE_LANGUAGES, default en,ta); others fall back to English. */
export function waLanguageFor(preferred: string | null | undefined): string {
  const approved = (process.env.WA_TEMPLATE_LANGUAGES ?? 'en,ta').split(',').map((s) => s.trim());
  const code = WA_LANGUAGE[preferred ?? 'en'] ?? 'en';
  return approved.includes(code) ? code : 'en';
}

/**
 * Email subjects for customer messages (the email body is the same text as the WhatsApp
 * message). {receipt_no} is filled in. Keys without a subject are not emailed (e.g. OTPs).
 */
export const EMAIL_SUBJECTS: Record<string, Record<'en' | 'ta' | 'ml' | 'kn' | 'te' | 'hi', string>> = {
  loan_created: {
    en: 'Your pawn ticket {receipt_no}',
    ta: 'உங்கள் அடகு சீட்டு {receipt_no}',
    ml: 'നിങ്ങളുടെ പണയ രസീത് {receipt_no}',
    kn: 'ನಿಮ್ಮ ಅಡವು ಚೀಟಿ {receipt_no}',
    te: 'మీ తాకట్టు చీటీ {receipt_no}',
    hi: 'आपकी गिरवी पर्ची {receipt_no}',
  },
  interest_due: {
    en: 'Loan {receipt_no}: due on {due_date}',
    ta: 'ரசீது {receipt_no}: {due_date} அன்று முடிகிறது',
    ml: 'രസീത് {receipt_no}: അവസാന തീയതി {due_date}',
    kn: 'ರಸೀದಿ {receipt_no}: ಕೊನೆಯ ದಿನಾಂಕ {due_date}',
    te: 'రసీదు {receipt_no}: గడువు {due_date}',
    hi: 'रसीद {receipt_no}: नियत तिथि {due_date}',
  },
  payment_received: {
    en: 'Payment received for loan {receipt_no}',
    ta: 'ரசீது {receipt_no}க்கு பணம் பெறப்பட்டது',
    ml: 'രസീത് {receipt_no}-ന് തുക ലഭിച്ചു',
    kn: 'ರಸೀದಿ {receipt_no}ಕ್ಕೆ ಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ',
    te: 'రసీదు {receipt_no}కు చెల్లింపు అందింది',
    hi: 'रसीद {receipt_no} का भुगतान प्राप्त हुआ',
  },
  loan_closed: {
    en: 'Loan {receipt_no} closed',
    ta: 'ரசீது {receipt_no} முடிக்கப்பட்டது',
    ml: 'രസീത് {receipt_no} അവസാനിപ്പിച്ചു',
    kn: 'ರಸೀದಿ {receipt_no} ಮುಕ್ತಾಯವಾಗಿದೆ',
    te: 'రసీదు {receipt_no} ముగిసింది',
    hi: 'रसीद {receipt_no} बंद हुई',
  },
  margin_alert: {
    en: 'Loan {receipt_no}: please visit the shop',
    ta: 'ரசீது {receipt_no}: கடைக்கு வரவும்',
    ml: 'രസീത് {receipt_no}: ദയവായി കടയിൽ വരിക',
    kn: 'ರಸೀದಿ {receipt_no}: ದಯವಿಟ್ಟು ಅಂಗಡಿಗೆ ಬನ್ನಿ',
    te: 'రసీదు {receipt_no}: దయచేసి దుకాణానికి రండి',
    hi: 'रसीद {receipt_no}: कृपया दुकान पर आएँ',
  },
  auction_notice: {
    en: 'Auction notice for loan {receipt_no}',
    ta: 'ரசீது {receipt_no}: ஏல அறிவிப்பு',
    ml: 'രസീത് {receipt_no}: ലേല അറിയിപ്പ്',
    kn: 'ರಸೀದಿ {receipt_no}: ಹರಾಜು ಸೂಚನೆ',
    te: 'రసీదు {receipt_no}: వేలం నోటీసు',
    hi: 'रसीद {receipt_no}: नीलामी सूचना',
  },
  auction_refund: {
    en: 'Loan {receipt_no}: auction surplus',
    ta: 'ரசீது {receipt_no}: ஏல மீதித் தொகை',
    ml: 'രസീത് {receipt_no}: ലേല മിച്ചത്തുക',
    kn: 'ರಸೀದಿ {receipt_no}: ಹರಾಜು ಹೆಚ್ಚುವರಿ ಮೊತ್ತ',
    te: 'రసీదు {receipt_no}: వేలం మిగులు',
    hi: 'रसीद {receipt_no}: नीलामी अधिशेष',
  },
};
EMAIL_SUBJECTS.interest_due_link = EMAIL_SUBJECTS.interest_due!;

export function emailSubjectFor(key: string, lang: string | null | undefined, vars: Record<string, string | number>): string | null {
  const s = EMAIL_SUBJECTS[key];
  if (!s) return null;
  const l = ((lang ?? 'en').slice(0, 2) as keyof typeof s) in s ? ((lang ?? 'en').slice(0, 2) as keyof typeof s) : 'en';
  return renderTemplate(s[l], vars);
}
