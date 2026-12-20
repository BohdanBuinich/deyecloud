export const KYIV = "Europe/Kyiv";
export type SiteTimeZone = string;

export function selectSiteTimeZone(value: unknown): SiteTimeZone {
  if (typeof value === "string" && value) {
    try { formatter(value); return value; } catch { /* Invalid configured zone. */ }
  }
  return KYIV;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: SiteTimeZone): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  const result = new Intl.DateTimeFormat("en-CA-u-ca-gregory-nu-latn", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  formatters.set(timeZone, result);
  return result;
}

export function siteParts(ts: number, zone: SiteTimeZone) {
  const p = Object.fromEntries(formatter(zone).formatToParts(ts * 1000).map(({ type, value }) => [type, value]));
  return { day: `${p.year.padStart(4, "0")}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}`, hour: Number(p.hour), minute: Number(p.minute) };
}

export const dayAt = (ts: number, zone: SiteTimeZone) => siteParts(ts, zone).day;

// UTC here is a representation of a calendar label for validation and arithmetic.
// The result is not the real time of midnight at the station.
export function calendarDayMs(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day ? ms : null;
}

export function addDays(day: string, days: number): string {
  const ms = calendarDayMs(day);
  if (ms == null) throw new RangeError(`Invalid calendar date ${day}`);
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

export function monthBounds(ym: string): [string, string] {
  const first = `${ym.slice(0, 7)}-01`;
  const ms = calendarDayMs(first);
  if (ms == null) throw new RangeError(`Invalid calendar month ${ym}`);
  const next = new Date(ms);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return [first, next.toISOString().slice(0, 10)];
}

export function offsetMinutes(ts: number, zone: SiteTimeZone): number {
  const whole = Math.floor(ts);
  const p = siteParts(whole, zone);
  return (Date.parse(`${p.day}T${p.time}Z`) / 1000 - whole) / 60;
}

// Convert the station's midnight or a daytime hour (used for forecast coverage
// and solar calculations) to a Unix timestamp. The second offset lookup is needed
// when the wall clock and UTC time land on opposite sides of a DST transition.
export function siteHourStart(day: string, hour: number, zone: SiteTimeZone): number {
  const ms = calendarDayMs(day);
  if (ms == null) throw new RangeError(`Invalid calendar date ${day}`);
  const wall = ms / 1000 + hour * 3600;
  const rough = wall - offsetMinutes(wall, zone) * 60;
  return wall - offsetMinutes(rough, zone) * 60;
}

export function dayBounds(day: string, zone: SiteTimeZone): [number, number] {
  return [siteHourStart(day, 0, zone), siteHourStart(addDays(day, 1), 0, zone)];
}

/** The real hours of a station-local day: 23, 24 or 25 one-hour slots, each with the
 *  wall-clock hour it starts at (on the autumn day 03:00 comes twice). */
export function hourSlots(day: string, zone: SiteTimeZone): { starts: number[]; hours: number[]; end: number } {
  const [from, end] = dayBounds(day, zone);
  const starts: number[] = [];
  for (let t = from; t < end; t += 3600) starts.push(t);
  return { starts, hours: starts.map((t) => siteParts(t, zone).hour), end };
}
