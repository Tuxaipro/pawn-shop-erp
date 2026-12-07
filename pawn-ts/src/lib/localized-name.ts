export type BilingualName = { nameEn: string; nameTa?: string | null; names?: unknown };

export const LANGUAGES = ['en', 'ta', 'ml', 'kn', 'te', 'hi'] as const;
export type AppLanguage = (typeof LANGUAGES)[number];

/**
 * The name in a language: Tamil from its own column, other languages from `names`
 * ({"ml": "...", ...}), English when the translation is missing.
 */
export function pickName(row: BilingualName, lang = 'en'): string {
  const l = lang.slice(0, 2);
  if (l === 'ta' && row.nameTa?.trim()) return row.nameTa.trim();
  if (l !== 'en' && l !== 'ta' && row.names && typeof row.names === 'object') {
    const v = (row.names as Record<string, unknown>)[l];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return row.nameEn;
}

/** @deprecated Use pickName (all languages). */
export const pickLocalizedName = pickName;

export function serializeBilingualName(row: BilingualName) {
  const names = row.names && typeof row.names === 'object' ? (row.names as Record<string, string>) : {};
  return {
    nameEn: row.nameEn,
    nameTa: row.nameTa ?? '',
    names,
    name: row.nameEn,
  };
}
