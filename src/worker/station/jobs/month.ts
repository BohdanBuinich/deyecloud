/* Last month compared once with Deye's month list, the certified record, early each
   month. Days Deye reports with real figures that are missing or differ here are
   rewritten (see history/month.ts). Retried hourly while days stay unresolved,
   closed on day 8: Deye can publish a month's last day late, but a genuine zero day
   must not retry all month. */
import { DAY_S, HOUR_S } from "../../../shared/durations";
import { addDays, dayAt, monthBounds, siteParts } from "../../../shared/siteTime";
import type { Job } from "./types";

export type MonthState = { ym: string; done: boolean } | null;
const FROM_DAY = 2, UNTIL_DAY = 8, HOUR = 9;

const prevMonth = (now: number, zone: string) => addDays(monthBounds(dayAt(now, zone))[0], -1).slice(0, 7);

export const monthJob: Job<MonthState> = {
  name: "month",
  initial: null,
  async run({ now, zone, history }, state) {
    const local = siteParts(now, zone);
    const dayOfMonth = Number(local.day.slice(-2));
    if (dayOfMonth < FROM_DAY || local.hour < HOUR) return { state, next: now + HOUR_S };
    const ym = prevMonth(now, zone);
    if (state?.ym === ym && state.done) return { state, next: now + DAY_S };
    const res = await history.refreshMonth(ym).catch(() => null);
    const done = dayOfMonth >= UNTIL_DAY || res?.gaps.length === 0;
    return { state: { ym, done }, next: now + (done ? DAY_S : HOUR_S) };
  },
};
