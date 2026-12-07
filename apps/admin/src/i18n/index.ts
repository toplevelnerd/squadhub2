import { createI18n } from 'vue-i18n';
import de from './locales/de.json';
import en from './locales/en.json';
import sv from './locales/sv.json';

export const SUPPORTED_LOCALES = ['de', 'en', 'sv'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];
const STORAGE_KEY = 'squadhub2.locale';

export function normalizeLocale(input: string | null | undefined): AppLocale {
  const base = (input ?? '').trim().toLowerCase().replace('_', '-').split('-')[0];
  return base === 'de' || base === 'sv' ? base : 'en';
}

function supportedLocale(input: string | null | undefined): boolean {
  return /^(de|en|sv)([-_].*)?$/i.test((input ?? '').trim());
}

export function resolveLocale(saved: string | null, browser: string | null): AppLocale {
  return normalizeLocale(supportedLocale(saved) ? saved : browser);
}

function initialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'en';
  const saved = window.localStorage.getItem(STORAGE_KEY);
  const preferred = navigator.languages?.find(supportedLocale) ?? navigator.language;
  return resolveLocale(saved, preferred);
}

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: initialLocale(),
  fallbackLocale: 'en',
  messages: { de, en, sv },
  missingWarn: false,
  fallbackWarn: false,
  datetimeFormats: {
    de: { short: { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' } },
    en: { short: { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } },
    sv: { short: { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' } },
  },
});

export function setAppLocale(input: string): void {
  const locale = normalizeLocale(input);
  i18n.global.locale.value = locale;
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  if (typeof window !== 'undefined') window.localStorage.setItem(STORAGE_KEY, locale);
}

export function translate(key: string): string {
  return i18n.global.t(key);
}
