import { APP_LOCALE, localeSettings, localized } from "../locales/config";
import { shellCatalog } from "../locales/shell";

export const numberLocale = localeSettings[APP_LOCALE].intl;
export const dateLocale = numberLocale;
export const formatNumber = (value: number, digits = 0) =>
  value.toLocaleString(numberLocale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const formatCalendarDate = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(day + "T00:00:00Z").toLocaleDateString(dateLocale, { ...options, timeZone: "UTC" });
export const shellCopy = localized(shellCatalog);
