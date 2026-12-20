/* The UI language: a signal, remembered on the device. Messages are precompiled at build
   time (tools/messages.ts); formatting a message only fills in values. Components that
   call useI18n() re-render when the language changes. */
import { effect, signal } from "@preact/signals";
import { IntlMessageFormat, type PrimitiveType } from "intl-messageformat";
import compiled from "virtual:messages";
import { APP_LOCALE, localeSettings, selectLocale, type AppLocale } from "../../shared/locales/config";
import { formatFor } from "../domain/format";
import type { MessageId } from "./catalog";

const STORAGE_KEY = "deye_language";
export type MessageValues = Record<string, PrimitiveType>;

function saved(): AppLocale {
  try { return selectLocale(localStorage.getItem(STORAGE_KEY) ?? APP_LOCALE); } catch { return APP_LOCALE; }
}

export const locale = signal<AppLocale>(typeof document === "undefined" ? APP_LOCALE : saved());
export const setLocale = (next: AppLocale) => { locale.value = next; };

if (typeof document !== "undefined") {
  effect(() => {
    document.documentElement.lang = locale.value;
    try { localStorage.setItem(STORAGE_KEY, locale.value); } catch { /* Storage is optional. */ }
  });
}

const formats = new Map<string, IntlMessageFormat>();

/** One message in one language. */
export function translate(lang: AppLocale, id: MessageId, values?: MessageValues): string {
  const key = `${lang}\u0000${id}`;
  let f = formats.get(key);
  if (!f) formats.set(key, f = new IntlMessageFormat(compiled[lang][id], localeSettings[lang].intl));
  return String(f.format(values));
}

export function useI18n() {
  const lang = locale.value;
  const t = (id: MessageId, values?: MessageValues) => translate(lang, id, values);
  return { locale: lang, setLocale, t, format: formatFor(lang) };
}
