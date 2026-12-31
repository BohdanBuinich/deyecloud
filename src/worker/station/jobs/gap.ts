/* A hole in the samples, refilled from Deye's history. The data logger often uploads
   its buffer minutes or hours after it reconnects, so the first refill can find
   nothing: retry hourly while the gap is mostly empty, give up after 24 hours. The inverter
   reads every three minutes, so a gap counts as filled at 90 % of those. */
import { DAY_S, HOUR_S } from "../../../shared/durations";
import { READING_EVERY_S } from "../../../shared/freshness";
import { addDays, dayAt, siteHourStart } from "../../../shared/siteTime";
import type { Sql } from "../storage/sql";
import { readJob, saveJob } from "./store";
import type { Job } from "./types";

/** `at` is when Deye was last asked, `until` when to give up. */
export interface PendingGap {
  from: number;
  to: number;
  at: number;
  until: number;
}

const GAP_RETRY_S = HOUR_S;
/** A gap Deye has not filled within this long is given up. */
const GAP_GIVE_UP_S = DAY_S;
/** Days back Deye's history is asked for. */
const GAP_MAX_DAYS = 7;
const FILLED = 0.9;

export const gapJob: Job<PendingGap | null> = {
  name: "gap",
  initial: null,
  async run({ sql, now, zone, history }, state) {
    if (!state) return { state, next: now + DAY_S };
    if (now - state.at < GAP_RETRY_S) return { state, next: state.at + GAP_RETRY_S };
    const earliest = siteHourStart(addDays(dayAt(now, zone), 1 - GAP_MAX_DAYS), 0, zone);
    const gap = { ...state, from: Math.max(state.from, earliest) };
    if (gap.to <= gap.from || now > gap.until) return { state: null, next: now + DAY_S };
    const want = Math.max(1, Math.floor((gap.to - gap.from) / READING_EVERY_S) - 1);
    const have = sql.one<{ n: number }>(
      "SELECT COUNT(*) AS n FROM samples WHERE ts > ? AND ts < ?",
      gap.from,
      gap.to,
    )!.n;
    if (have >= want * FILLED) return { state: null, next: now + DAY_S };
    await history
      .refillDays(dayAt(gap.from, zone), dayAt(gap.to, zone))
      .catch((e) => console.warn("Gap refill failed", e));
    return { state: { ...gap, at: now }, next: now + GAP_RETRY_S };
  },
};

/** Records a hole in the samples between `from` and `to` and makes the job due now. */
export function noteGap(sql: Sql, from: number, to: number, now: number): void {
  const saved = readJob<PendingGap>(sql, gapJob.name);
  const pending = saved?.state;
  const state: PendingGap = {
    from: Math.min(pending?.from ?? from, from),
    to: Math.max(pending?.to ?? to, to),
    at: 0,
    until: now + GAP_GIVE_UP_S,
  };
  saveJob(sql, gapJob.name, { next_run: now, state, last_run: saved?.last_run ?? null, last_error: null });
}
