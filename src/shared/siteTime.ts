/* The station's calendar: days are labels ("2026-12-20"), times are unix seconds, and the
   zone's clock changes make some days 23 or 25 hours long. */
import { DAY_S, HOUR_S, MINUTE_S } from "./durations";

export const KYIV = "Europe/Kyiv";

export const pad2 = (n: number): string => String(n).padStart(2, "0");

export function selectSiteTimeZone(value: unknown): string {
  if (typeof value === "string" && value) {
    try {
      formatter(value);
      return value;
    } catch {
      /* Invalid configured zone. */
    }
  }
  return KYIV;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  const result = new Intl.DateTimeFormat("en-CA-u-ca-gregory-nu-latn", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  formatters.set(timeZone, result);
  return result;
}

export function siteParts(ts: number, zone: string) {
  const p = Object.fromEntries(
    formatter(zone)
      .formatToParts(ts * 1000)
      .map(({ type, value }) => [type, value]),
  );
  return {
    day: `${p.year.padStart(4, "0")}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}:${p.second}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
  };
}

export const dayAt = (ts: number, zone: string) => siteParts(ts, zone).day;

/** A calendar label as UTC milliseconds, for checking and arithmetic; null when it is not
 *  a real date. It is not the time of midnight at the station. */
export function calendarDayMs(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day ? ms : null;
}

export function addDays(day: string, days: number): string {
  const ms = calendarDayMs(day);
  if (ms == null) throw new RangeError(`Invalid calendar date ${day}`);
  return new Date(ms + days * DAY_S * 1000).toISOString().slice(0, 10);
}

/** Every day of [first, end). */
export function daysBetween(first: string, end: string): string[] {
  const days: string[] = [];
  for (let day = first; day < end; day = addDays(day, 1)) days.push(day);
  return days;
}

/** Start of the month `offset` months away. Accepts a day or a YYYY-MM label. */
export function monthStart(ym: string, offset = 0): string {
  const first = `${ym.slice(0, 7)}-01`;
  const ms = calendarDayMs(first);
  if (ms == null) throw new RangeError(`Invalid calendar month ${ym}`);
  const date = new Date(ms);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

export function monthBounds(ym: string): [string, string] {
  return [monthStart(ym), monthStart(ym, 1)];
}

export function daysInMonth(ym: string): number {
  const next = new Date(monthStart(ym, 1));
  next.setUTCDate(0);
  return next.getUTCDate();
}

export function offsetMinutes(ts: number, zone: string): number {
  const whole = Math.floor(ts);
  const p = siteParts(whole, zone);
  return (Date.parse(`${p.day}T${p.time}Z`) / 1000 - whole) / MINUTE_S;
}

/** When a wall-clock hour of a station day happens. The second offset lookup is for days
 *  when the wall clock and UTC fall on opposite sides of a clock change. */
export function siteHourStart(day: string, hour: number, zone: string): number {
  const ms = calendarDayMs(day);
  if (ms == null) throw new RangeError(`Invalid calendar date ${day}`);
  const wall = ms / 1000 + hour * HOUR_S;
  const rough = wall - offsetMinutes(wall, zone) * MINUTE_S;
  return wall - offsetMinutes(rough, zone) * MINUTE_S;
}

/** A station day as [start, end). */
export function dayBounds(day: string, zone: string): [number, number] {
  return [siteHourStart(day, 0, zone), siteHourStart(addDays(day, 1), 0, zone)];
}

/** The real hours of a station day: 23, 24 or 25 one-hour slots, each with the wall-clock
 *  hour it starts at (on the autumn day 03:00 comes twice). */
export interface HourSlots {
  starts: number[];
  hours: number[];
  end: number;
}

export function hourSlots(day: string, zone: string): HourSlots {
  const [from, end] = dayBounds(day, zone);
  const starts: number[] = [];
  for (let t = from; t < end; t += HOUR_S) starts.push(t);
  return { starts, hours: starts.map((t) => siteParts(t, zone).hour), end };
}
