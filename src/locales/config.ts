export const localeSettings = {
  uk: { intl: "uk-UA", powerUnits: { w: "Вт", kw: "кВт", hz: "Гц" } },
} as const;

export type AppLocale = keyof typeof localeSettings;
const DEFAULT_LOCALE = "uk" satisfies AppLocale;

export function selectLocale(value: unknown): AppLocale {
  return typeof value === "string" && Object.hasOwn(localeSettings, value) ? value as AppLocale : DEFAULT_LOCALE;
}

export const APP_LOCALE = selectLocale(import.meta.env?.VITE_APP_LOCALE);

export function localized<T>(
  catalog: { [DEFAULT_LOCALE]: T } & Partial<Record<AppLocale, NoInfer<T>>>,
  locale = APP_LOCALE,
): T {
  return catalog[locale] ?? catalog[DEFAULT_LOCALE];
}
