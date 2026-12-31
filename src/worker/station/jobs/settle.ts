/* Yesterday's totals, read again after midnight. The live poll stores Deye's running
   figures, so the last minutes of a day can be missing, and on a month's last day
   Deye may publish nothing until morning. Retry hourly; an answer after 08:00 is final. */
import { HOUR_S, MINUTE_S } from "../../../shared/durations";
import { addDays, dayBounds, siteHourStart, siteParts } from "../../../shared/siteTime";
import type { Job } from "./types";

export type SettleState = { day: string; done: boolean } | null;
/** How long after midnight the day before is first read. */
const AFTER_MIDNIGHT_S = 5 * MINUTE_S;
const SETTLE_FINAL_HOUR = 8;

export const settleJob: Job<SettleState> = {
  name: "settle",
  initial: null,
  async run({ now, zone, history }, state) {
    const local = siteParts(now, zone);
    const day = addDays(local.day, -1);
    const midnight = dayBounds(local.day, zone)[1] + AFTER_MIDNIGHT_S;
    const finalAt = siteHourStart(local.day, SETTLE_FINAL_HOUR, zone);
    if (state?.day === day && state.done) return { state, next: midnight };
    const got = await history.refillDays(day, day).then(
      (r) => r.totalsDays.includes(day),
      () => false,
    );
    const done = got && local.hour >= SETTLE_FINAL_HOUR;
    return { state: { day, done }, next: done ? midnight : got && now < finalAt ? finalAt : now + HOUR_S };
  },
};
