import { localeSettings, type AppLocale } from "../../shared/locales/config";
import { addDays, dayAt, hourSlots, offsetMinutes, selectSiteTimeZone, siteParts } from "../../shared/siteTime";

/** The station calendar (Europe/Kyiv unless the build says otherwise). */
const TZ = selectSiteTimeZone(import.meta.env?.VITE_SITE_TIME_ZONE);
const NBSP = "\u00a0";

const formatters = new Map<AppLocale, ReturnType<typeof createFormat>>();

export function formatFor(locale: AppLocale) {
  const existing = formatters.get(locale);
  if (existing) return existing;
  const format = createFormat(locale);
  formatters.set(locale, format);
  return format;
}

function createFormat(locale: AppLocale) {
  const { intl, powerUnits, durationUnits } = localeSettings[locale];
  const nf = (options: Intl.NumberFormatOptions) => new Intl.NumberFormat(intl, options);
  const date = (options: Intl.DateTimeFormatOptions) => {
    const f = new Intl.DateTimeFormat(intl, { ...options, timeZone: "UTC" });
    return (t: number | Date) => f.format(t);
  };
  const k0 = nf({ maximumFractionDigits: 0 });
  const k1 = nf({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const k2 = nf({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const kw = nf({ minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const axisN = nf({ useGrouping: false, maximumFractionDigits: 1 });
  const measurementNumber = nf({ maximumFractionDigits: 8 });
  const longDay = date({ day: "numeric", month: "long" });
  const shortDay = new Intl.DateTimeFormat(intl, { day: "numeric", month: "short", timeZone: "UTC" });
  const weekday = date({ weekday: "short" });
  const monthYear = date({ month: "long", year: "numeric" });
  const monthLong = date({ month: "long" });
  const monthAbbr = date({ month: "short" });
  const relative = new Intl.RelativeTimeFormat(intl, { numeric: "auto" });
  const capital = (value: string) => value[0].toLocaleUpperCase(intl) + value.slice(1);
  const dayLabel = (day: string) => longDay(dayDate(day));
  const dayShort = (day: string) => shortDay.format(dayDate(day)).replace(/\.$/, "");
  const when = (ts: number, currentDay: string, label: (day: string) => string) => {
    const day = dayOf(ts);
    return day === currentDay ? hhmm(ts) : `${label(day)}, ${hhmm(ts)}`;
  };
  const dur = (min: number) => {
    const m = Math.max(0, Math.round(min));
    const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60;
    const [day, hour, minute] = durationUnits;
    const part = (n: number, unit: string) => `${k0.format(n)}${NBSP}${unit}`;
    return (d ? [part(d, day), h ? part(h, hour) : ""] : h ? [part(h, hour), r ? part(r, minute) : ""] : [part(r, minute)]).filter(Boolean).join(NBSP);
  };
  return {
    k0, k1, k2, kw, axisN, dayLabel, dur,
    money: nf({ style: "currency", currency: "UAH", maximumFractionDigits: 0 }),
    tariff: nf({ style: "currency", currency: "UAH", maximumFractionDigits: 2 }),
    inputNumber: nf({ useGrouping: false, maximumFractionDigits: 12 }),
    measurement: (value: string) => value.trim() && Number.isFinite(Number(value)) ? measurementNumber.format(Number(value)) : value,
    /** Energy in kWh: one decimal, two below 0.1 so a small share never reads as "0". */
    kwh: (v: number) => v < 0.005 ? "0" : v < 0.095 ? k2.format(v) : k1.format(v),
    kwText: (w: number) => `${kw.format(w / 1000)}${NBSP}${powerUnits.kw}`,
    dayShort,
    dayRangeShort: (from: string, to: string) => shortDay.formatRange(dayDate(from), dayDate(to)).replace(/\.$/, ""),
    dayLabelWeek: (day: string) => `${dayLabel(day)}, ${weekday(dayDate(day)).toLocaleLowerCase(intl)}`,
    monthLabel: (day: string) => capital(monthYear(dayDate(day))),
    monthName: (m: number) => capital(monthLong(Date.UTC(2000, m - 1, 1))),
    monthShort: (m: number) => monthAbbr(Date.UTC(2000, m - 1, 1)).replace(/\.$/, ""),
    /** "Today", "Yesterday" or the date. */
    relDay: (day: string, currentDay: string) => day === currentDay ? capital(relative.format(0, "day"))
      : day === addDays(currentDay, -1) ? capital(relative.format(-1, "day")) : dayLabel(day),
    /** The clock time, with the date on any other day than `currentDay`. */
    whenText: (ts: number, currentDay: string) => when(ts, currentDay, dayLabel),
    whenShort: (ts: number, currentDay: string) => when(ts, currentDay, dayShort),
  };
}

/** value / max as a 0…1 share, safe for zero, negative and missing values. */
export const share = (value: number | null | undefined, max: number | null | undefined): number => {
  if (value == null || !max || !Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
};

/* ── Station calendar ── */

/** Clock time at the station: "16:10". */
export const hhmm = (ts: number) => siteParts(ts, TZ).time.slice(0, 5);
/** The station gives times once per reading; the page counts down to them in between. */
export const minutesUntil = (at: number, now: number) => Math.max(0, (at - now) / 60);

/** Station-local day of a timestamp: "2026-12-19". */
export const dayOf = (ts: number) => dayAt(ts, TZ);
export const siteOffsetMinutes = (ts: number) => offsetMinutes(ts, TZ);
export const shiftDay = addDays;

const ymd = (day: string) => day.split("-").map(Number) as [number, number, number];
const dayDate = (day: string) => { const [y, m, d] = ymd(day); return Date.UTC(y, m - 1, d); };


/** The real hours of a station-local day (23 or 25 on a clock change). */
export const hourSlotsOf = (day: string) => hourSlots(day, TZ);
export const daysInMonth = (day: string) => { const [y, m] = ymd(day); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
