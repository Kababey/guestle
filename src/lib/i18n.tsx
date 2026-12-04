import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { formatEventDate, formatEventRange, intlLocale, translate, type Vars } from '@shared/i18n';
import type { Locale } from '@shared/settings';

interface I18n {
  locale: Locale;
  t: (key: string, vars?: Vars) => string;
  /** Formats a timestamp in the viewer's time zone. */
  dateTime: (iso: string | null | undefined, opts?: Intl.DateTimeFormatOptions) => string;
  /** Formats in the event's time zone. */
  eventDate: (iso: string, tz: string, opts?: Intl.DateTimeFormatOptions) => string;
  eventRange: (start: string, end: string, tz: string) => string;
  number: (n: number) => string;
  relative: (iso: string) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const t = useCallback((key: string, vars?: Vars) => translate(locale, key, vars), [locale]);
  const value = useMemo<I18n>(() => {
    const tag = intlLocale(locale);
    const rtf = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' });
    return {
      locale,
      t,
      dateTime: (iso, opts = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) =>
        iso ? new Intl.DateTimeFormat(tag, opts).format(new Date(iso)) : '',
      eventDate: (iso, tz, opts) => formatEventDate(iso, locale, tz, opts),
      eventRange: (start, end, tz) => formatEventRange(start, end, locale, tz),
      number: n => new Intl.NumberFormat(tag).format(n),
      relative: iso => {
        const diff = (Date.parse(iso) - Date.now()) / 1000;
        const abs = Math.abs(diff);
        if (abs < 45) return rtf.format(Math.round(diff), 'second');
        if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
        if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
        return rtf.format(Math.round(diff / 86400), 'day');
      },
    };
  }, [locale, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useI18n outside I18nProvider');
  return ctx;
}

export const useT = () => useI18n().t;
