import { useTranslation } from 'react-i18next';

const LANGS = [
  ['ml', 'മലയാളം'],
  ['kn', 'ಕನ್ನಡ'],
  ['te', 'తెలుగు'],
  ['hi', 'हिन्दी'],
] as const;

/** Names in Malayalam, Kannada, Telugu and Hindi (English is used where one is empty). */
export function OtherNamesInputs({ value, onChange }: { value?: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  const { t } = useTranslation('masters');
  const v = value ?? {};
  return (
    <details className="mt-2 max-w-xs">
      <summary className="cursor-pointer text-xs font-semibold text-gold-ink">{t('other_languages', { defaultValue: 'Other languages' })}</summary>
      <div className="mt-2 grid gap-1.5">
        {LANGS.map(([code, label]) => (
          <label key={code} className="flex items-center gap-2 text-xs" lang={code}>
            <span className="w-16 shrink-0 text-ink-2">{label}</span>
            <input
              value={v[code] ?? ''}
              onChange={(e) => onChange({ ...v, [code]: e.target.value })}
              maxLength={200}
              className="min-h-9 w-full rounded-lg border border-line-2 px-2 text-sm"
            />
          </label>
        ))}
      </div>
    </details>
  );
}
