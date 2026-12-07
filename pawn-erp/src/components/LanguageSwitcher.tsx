import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAuthToken } from '../api/client';
import { settingsApi } from '../api/settings';
import { changeLanguage } from '../i18n';
import { baseLang, LANGUAGES } from '../lib/languages';
import { cn } from '../lib/cn';

/**
 * Segmented switch for the shop's languages (up to three); a list when there are more.
 * Signed-in staff get the shop's languages from settings. Pages without a staff sign-in
 * (login, customer portal) pass `languages`, because the settings call would be refused.
 */
export function LanguageSwitcher({ languages }: { languages?: string[] } = {}) {
  const { i18n, t } = useTranslation();
  const { data: org } = useQuery({
    queryKey: ['settings', 'organization'],
    queryFn: () => settingsApi.getOrganization(),
    staleTime: 300_000,
    enabled: !languages && !!getAuthToken(),
  });
  const fromShop = languages ?? org?.supportedLanguages;
  const codes: string[] = fromShop?.length ? fromShop : ['en', 'ta'];
  const current = baseLang(i18n.language);
  const list = LANGUAGES.filter((l) => codes.includes(l.code) || l.code === current);

  if (list.length > 3) {
    return (
      <select
        aria-label={t('topbar.language')}
        value={current}
        onChange={(e) => void changeLanguage(e.target.value)}
        className="min-h-10 rounded-[10px] border border-line-2 bg-white px-2.5 text-sm text-ink"
      >
        {list.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div role="group" aria-label={t('topbar.language')} className="flex overflow-hidden rounded-[10px] border border-line-2">
      {list.map((l) => (
        <button
          key={l.code}
          type="button"
          lang={l.code}
          aria-pressed={current === l.code}
          onClick={() => void changeLanguage(l.code)}
          className={cn('min-h-[38px] px-3 text-[13px]', current === l.code ? 'bg-navy font-bold text-white' : 'bg-white text-ink hover:bg-page')}
        >
          {l.short}
        </button>
      ))}
    </div>
  );
}
