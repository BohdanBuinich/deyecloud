import { calendarDayMs } from "../../shared/siteTime";

/** Days in the inclusive range [from, to] of calendar dates. */
export const addDaysCount = (from: string, to: string) => Math.round((calendarDayMs(to)! - calendarDayMs(from)!) / 86_400_000) + 1;
