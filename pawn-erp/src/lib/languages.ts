/** Languages the app can show. Tamil, Malayalam, Kannada and Telugu match the four target states; Hindi for staff and customers across states. */
export const LANGUAGES = [
  { code: 'en', label: 'English', short: 'EN', font: 'Inter' },
  { code: 'ta', label: 'தமிழ்', short: 'தமிழ்', font: 'Noto Sans Tamil' },
  { code: 'ml', label: 'മലയാളം', short: 'മലയാളം', font: 'Noto Sans Malayalam' },
  { code: 'kn', label: 'ಕನ್ನಡ', short: 'ಕನ್ನಡ', font: 'Noto Sans Kannada' },
  { code: 'te', label: 'తెలుగు', short: 'తెలుగు', font: 'Noto Sans Telugu' },
  { code: 'hi', label: 'हिन्दी', short: 'हिन्दी', font: 'Noto Sans Devanagari' },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]['code'];
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as LanguageCode[];

export function languageLabel(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

export function baseLang(lang: string | undefined): LanguageCode {
  const l = (lang ?? 'en').slice(0, 2) as LanguageCode;
  return LANGUAGE_CODES.includes(l) ? l : 'en';
}
