/* Single values as Deye sends them: numbers as numbers or text, times in several forms. */
import { calendarDayMs } from "../../shared/siteTime";

/** A finite number from a number or a numeric string; anything else is null. */
export function number(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;

/** Unix seconds from seconds, milliseconds or an ISO time with an explicit offset. */
export function seconds(value: unknown): number | null {
  const n = number(value);
  if (n != null) return n > 0 ? Math.floor(n > 1e12 ? n / 1000 : n) : null;
  if (typeof value !== "string" || !ISO_WITH_OFFSET.test(value) || calendarDayMs(value.slice(0, 10)) == null) return null;
  const ms = Date.parse(value);
  return ms > 0 ? Math.floor(ms / 1000) : null;
}
