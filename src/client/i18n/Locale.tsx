import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createIntl, createIntlCache, type IntlShape, type PrimitiveType } from "react-intl";
import { APP_LOCALE, availableLocales, localeSettings, selectLocale, type AppLocale } from "../../shared/locales/config";
import { formatFor } from "../domain/format";
import { messages, type MessageId } from "./catalog";

const STORAGE_KEY = "deye_language";
const cache = createIntlCache();
const translations = new Map<AppLocale, IntlShape>(availableLocales.map((locale) => [
  locale, createIntl({ locale: localeSettings[locale].intl, messages: messages[locale] }, cache),
]));
export type MessageValues = Record<string, PrimitiveType>;

const Context = createContext<{ locale: AppLocale; setLocale: (locale: AppLocale) => void }>({
  locale: APP_LOCALE, setLocale() {},
});

function initialLocale() {
  try { return selectLocale(localStorage.getItem(STORAGE_KEY) ?? APP_LOCALE); }
  catch { return APP_LOCALE; }
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState(initialLocale);
  useEffect(() => {
    document.documentElement.lang = locale;
    try { localStorage.setItem(STORAGE_KEY, locale); } catch { /* Storage is optional. */ }
  }, [locale]);
  return <Context value={{ locale, setLocale }}>{children}</Context>;
}

export function useI18n() {
  const { locale, setLocale } = useContext(Context);
  const t = (id: MessageId, values?: MessageValues) =>
    translations.get(locale)!.formatMessage({ id }, values);
  return { locale, setLocale, t, format: formatFor(locale) };
}
