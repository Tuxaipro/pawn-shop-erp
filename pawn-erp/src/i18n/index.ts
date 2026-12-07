import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { LANGUAGE_CODES } from '../lib/languages';

/**
 * One JSON file per namespace per language (i18n/<lang>/<namespace>.json).
 * English and Tamil are bundled; Malayalam, Kannada, Telugu and Hindi load when chosen.
 * A missing key falls back to English.
 */
const bundled = import.meta.glob<{ default: Record<string, unknown> }>(['./en/*.json', './ta/*.json'], { eager: true });
const lazy = import.meta.glob<{ default: Record<string, unknown> }>(['./ml/*.json', './kn/*.json', './te/*.json', './hi/*.json']);

const parse = (path: string) => {
  const m = /\.\/(\w+)\/(\w+)\.json$/.exec(path)!;
  return { lang: m[1]!, ns: m[2]! };
};

const resources: Record<string, Record<string, Record<string, unknown>>> = {};
for (const [path, mod] of Object.entries(bundled)) {
  const { lang, ns } = parse(path);
  (resources[lang] ??= {})[ns] = mod.default;
}

export const NAMESPACES = Object.keys(resources.en ?? {});

const loaded = new Set(['en', 'ta']);
async function loadLanguage(lng: string) {
  const lang = lng.slice(0, 2);
  if (loaded.has(lang)) return;
  const files = Object.entries(lazy).filter(([p]) => p.startsWith(`./${lang}/`));
  await Promise.all(
    files.map(async ([path, load]) => {
      const { ns } = parse(path);
      i18n.addResourceBundle(lang, ns, (await load()).default, true, true);
    })
  );
  loaded.add(lang);
}

function applyDocumentLanguage(lng: string) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lng.slice(0, 2);
}

i18n.on('languageChanged', (lng) => {
  applyDocumentLanguage(lng);
  void loadLanguage(lng).then(() => i18n.emit('loaded', { [lng]: NAMESPACES }));
});

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    partialBundledLanguages: true,
    ns: NAMESPACES,
    defaultNS: 'common',
    fallbackLng: 'en',
    supportedLngs: LANGUAGE_CODES,
    nonExplicitSupportedLngs: true,
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: 'language',
      caches: ['localStorage'],
    },
    interpolation: { escapeValue: false },
    react: { bindI18nStore: 'added' },
  });

/** Switch language, loading its text first so the screen never flashes English. */
export async function changeLanguage(lng: string) {
  await loadLanguage(lng);
  await i18n.changeLanguage(lng);
}

void loadLanguage(i18n.language ?? 'en');
applyDocumentLanguage(i18n.language ?? 'en');

export default i18n;
