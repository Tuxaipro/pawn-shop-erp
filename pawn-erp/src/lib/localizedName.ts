import { baseLang } from './languages';

export type BilingualName = { nameEn: string; nameTa?: string; name?: string; names?: Record<string, string> | null };

/** Name in the UI language: Tamil column, other languages from `names`, else English. */
export function localizedName(item: BilingualName, lang: string): string {
  const l = baseLang(lang);
  if (l === 'ta' && item.nameTa?.trim()) return item.nameTa.trim();
  if (l !== 'en' && l !== 'ta') {
    const v = item.names?.[l];
    if (v?.trim()) return v.trim();
  }
  return item.nameEn || item.name || '';
}
