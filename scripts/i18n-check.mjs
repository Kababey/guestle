#!/usr/bin/env node
// Checks that every UI/email string has a translation in each locale and that
// {placeholders} match. Run with `npm run i18n:check` (used in CI).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const files = [];
const walk = dir => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(name) && !name.includes('worker-configuration')) files.push(p);
  }
};
walk(join(root, 'src'));
walk(join(root, 'worker'));

// t('…'), t("…") and t(ctx, '…')
const pattern = /\bt\(\s*(?:ctx\s*,\s*)?(['"])((?:\\.|(?!\1).)*)\1/g;
const keys = new Set();
for (const file of files) {
  for (const m of readFileSync(file, 'utf8').matchAll(pattern)) keys.add(m[2].replace(/\\(['"])/g, '$1'));
}

const vars = s => (s.match(/\{\w+\}/g) ?? []).sort().join();
let failed = false;
for (const name of readdirSync(join(root, 'shared/locales'))) {
  const { [name.replace(/\.ts$/, '')]: dict } = await import(join(root, 'shared/locales', name));
  const missing = [...keys].filter(k => !(k in dict));
  const unused = Object.keys(dict).filter(k => !keys.has(k));
  const mismatched = [...keys].filter(k => k in dict && vars(k) !== vars(dict[k]));
  console.log(`${name}: ${keys.size - missing.length}/${keys.size} translated`);
  for (const k of missing) console.log(`  missing:    ${k}`);
  for (const k of mismatched) console.log(`  {vars} differ: ${k}`);
  for (const k of unused) console.log(`  unused:     ${k}`);
  if (missing.length || mismatched.length) failed = true;
}
process.exit(failed ? 1 : 0);
