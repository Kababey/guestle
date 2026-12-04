// Tiny gettext-style i18n: English source strings are the keys, other locales map
// them to translations. Missing translations fall back to English, so adding a
// language is just adding a file under shared/locales/.

import type { Locale } from './settings';
import { tr } from './locales/tr';

const dictionaries: Record<Locale, Record<string, string>> = { en: {}, tr };

export const LOCALES: { code: Locale; name: string; intl: string }[] = [
  { code: 'en', name: 'English', intl: 'en-GB' },
  { code: 'tr', name: 'Türkçe', intl: 'tr-TR' },
];

export type Vars = Record<string, string | number>;

export function translate(locale: Locale, key: string, vars?: Vars): string {
  const template = dictionaries[locale]?.[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export function intlLocale(locale: Locale): string {
  return LOCALES.find(l => l.code === locale)?.intl ?? 'en-GB';
}

/** Formats an ISO instant in the event's time zone, e.g. "Thu, 14 May 2026, 09:30". */
export function formatEventDate(
  iso: string,
  locale: Locale,
  timeZone: string,
  opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' },
): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), { ...opts, timeZone }).format(d);
  } catch {
    return new Intl.DateTimeFormat(intlLocale(locale), opts).format(d);
  }
}

/** "14 May 2026, 09:30 – 17:00" style range in the event time zone. */
export function formatEventRange(startsAt: string, endsAt: string, locale: Locale, timeZone: string): string {
  if (!startsAt) return '';
  const start = formatEventDate(startsAt, locale, timeZone);
  if (!endsAt) return start;
  const sameDay =
    formatEventDate(startsAt, locale, timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }) ===
    formatEventDate(endsAt, locale, timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const end = sameDay
    ? formatEventDate(endsAt, locale, timeZone, { hour: '2-digit', minute: '2-digit' })
    : formatEventDate(endsAt, locale, timeZone);
  return `${start} – ${end}`;
}
