/* History periods: moving through days / months / years, and the month and year
   roll-ups the History screen shows. Pure: tested. */
import type { MonthRow, YearRow } from "../../shared/contract";
import { APP_LOCALE, type AppLocale } from "../../shared/locales/config";
import { formatFor, daysInMonth, shiftDay } from "./format";

export type Period = "day" | "month" | "year";

/** The part of a date that names the period: "2026-12-19", "2026-12" or "2026". */
export const periodKey = (p: Period, date: string) => date.slice(0, p === "day" ? 10 : p === "month" ? 7 : 4);

/** The same period `d` steps away. Months and years always land on their first day. */
export function shiftPeriod(p: Period, date: string, d: number): string {
  if (p === "day") return shiftDay(date, d);
  const [y, m] = date.split("-").map(Number);
  if (p === "month") {
    const t = new Date(Date.UTC(y, m - 1 + d, 1));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-01`;
  }
  return `${y + d}-01-01`;
}

/** One bar: a day of a month or a month of a year. */
export interface PeriodItem {
  label: string;
  total: number | null;    // kWh used, null = unknown
  batt: number;            // of which from the battery
  outMin: number | null;   // minutes without mains, null = unknown
  current: boolean;        // the period still running (numbers grow)
  whole: boolean;          // over, and every day of it is on record
}

export interface PeriodSummary {
  items: (PeriodItem | null)[];   // one slot per day / month; null = no data or future
  total: number | null;
  batt: number;
  buy: number;
  outMin: number;
  knownMin: number;                // minutes the grid state is known for
  withOutages: number;             // days / months that had an outage
}

const item = (label: string, { use, discharge, outage_min, known_min }: MonthRow | YearRow, current: boolean, whole: boolean): PeriodItem | null => {
  const outMin = outage_min != null && (outage_min > 0 || (known_min ?? 0) > 0) ? Math.round(outage_min) : null;
  if (use == null && outMin == null) return null;
  const total = use == null ? null : Math.max(0, use);
  return { label, total, batt: Math.min(total ?? 0, Math.max(0, discharge ?? 0)), outMin, current, whole };
};

function summarize(items: (PeriodItem | null)[], rows: { known_min: number | null; buy: number | null }[]): PeriodSummary {
  const real = items.filter((o): o is PeriodItem => !!o);
  const sum = (f: (o: PeriodItem) => number) => real.reduce((s, o) => s + f(o), 0);
  return {
    items,
    total: real.some((o) => o.total != null) ? sum((o) => o.total ?? 0) : null,
    batt: sum((o) => o.batt),
    outMin: sum((o) => o.outMin ?? 0),
    withOutages: real.filter((o) => o.outMin).length,
    knownMin: rows.reduce((s, r) => s + (r.known_min ?? 0), 0),
    buy: rows.reduce((s, r) => s + (r.buy ?? 0), 0),
  };
}

export function monthSummary(date: string, rows: MonthRow[], todayStr: string, locale: AppLocale = APP_LOCALE): PeriodSummary {
  const { dayLabel } = formatFor(locale);
  const ym = date.slice(0, 7);
  const by = new Map(rows.filter((r) => r.day.slice(0, 7) === ym && r.day <= todayStr).map((r) => [r.day, r]));
  const items = Array.from({ length: daysInMonth(date) }, (_, i) => {
    const day = `${ym}-${String(i + 1).padStart(2, "0")}`;
    const r = by.get(day);
    return r ? item(dayLabel(day), r, day === todayStr, day < todayStr) : null;
  });
  return summarize(items, [...by.values()]);
}

export function yearSummary(date: string, rows: YearRow[], todayStr: string, locale: AppLocale = APP_LOCALE): PeriodSummary {
  const { monthName } = formatFor(locale);
  const y = date.slice(0, 4), cur = todayStr.slice(0, 7);
  const by = new Map(rows.filter((r) => r.month.slice(0, 4) === y && r.month <= cur).map((r) => [r.month, r]));
  const items = Array.from({ length: 12 }, (_, i) => {
    const ym = `${y}-${String(i + 1).padStart(2, "0")}`;
    const r = by.get(ym);
    return r ? item(monthName(i + 1), r, ym === cur, ym < cur && r.days >= daysInMonth(ym)) : null;
  });
  return summarize(items, [...by.values()]);
}

/** Average use of the whole days or months. One still running, or with days missing, would pull it down. */
export function averageTotal(items: (PeriodItem | null)[]): number | null {
  const totals = items.flatMap((o) => o?.whole && o.total != null ? [o.total] : []);
  return totals.length ? totals.reduce((s, v) => s + v, 0) / totals.length : null;
}

/** The periods with the longest outages, longest first. */
export const longestOutages = (items: (PeriodItem | null)[], n = 4): PeriodItem[] =>
  items.filter((o): o is PeriodItem => !!o && !!o.outMin).sort((a, b) => (b.outMin ?? 0) - (a.outMin ?? 0)).slice(0, n);
