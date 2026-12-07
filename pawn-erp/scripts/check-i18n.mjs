// Reports keys that are missing (or have different {{placeholders}}) in each language compared with English.
// Usage: node scripts/check-i18n.mjs [--with-help]
// help.json (long help-panel text) is skipped unless --with-help is given; untranslated help falls back to English.
// Exit code 1 when Tamil (bundled) is missing keys or any language has mismatched placeholders.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n');
const withHelp = process.argv.includes('--with-help');
const langs = readdirSync(root).filter((d) => d !== 'en' && !d.includes('.'));
const flat = (o, pre = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    const p = pre ? `${pre}.${k}` : k;
    if (v && typeof v === 'object') flat(v, p, out);
    else out[p] = String(v);
  }
  return out;
};
const ph = (s) => (s.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []).sort().join(',');
let failed = false;
for (const lang of langs) {
  let missing = 0;
  const bad = [];
  for (const file of readdirSync(join(root, 'en'))) {
    if (file === 'help.json' && !withHelp) continue;
    const en = flat(JSON.parse(readFileSync(join(root, 'en', file), 'utf8')));
    const p = join(root, lang, file);
    const other = existsSync(p) ? flat(JSON.parse(readFileSync(p, 'utf8'))) : {};
    for (const [k, v] of Object.entries(en)) {
      if (!(k in other)) { missing++; if (bad.length < 15) bad.push(`missing ${file}:${k}`); }
      else if (ph(v) !== ph(other[k])) bad.push(`placeholders ${file}:${k}`);
    }
  }
  console.log(`${lang}: ${missing} missing`);
  for (const b of bad) console.log('   ', b);
  if (lang === 'ta' && missing) failed = true;
  if (bad.some((b) => b.startsWith('placeholders'))) failed = true;
}
process.exit(failed ? 1 : 0);
