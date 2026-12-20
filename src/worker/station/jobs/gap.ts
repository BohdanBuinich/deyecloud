/* A hole in the samples, refilled from Deye's history. The data logger often uploads
   its buffer minutes or hours after it reconnects, so the first refill can find
   nothing: retry hourly while the gap is mostly empty, give up after 24 hours. Deye's
   history has five-minute frames, so a gap counts as filled at 90 % of those. */
import { addDays, dayAt, siteHourStart } from "../../../shared/siteTime";
import type { Job } from "./types";

export type PendingGap = { from: number; to: number; at: number; until: number } | null;

const GAP_RETRY_S = 3600;
/** A gap Deye has not filled within this long is given up. */
export const GAP_GIVE_UP_S = 24 * 3600;
/** Days back Deye's history is asked for. */
const GAP_MAX_DAYS = 7;
const FRAME_S = 300, FILLED = 0.9;

export const gapJob: Job<PendingGap> = {
  name: "gap",
  initial: null,
  async run({ sql, now, zone, history }, state) {
    if (!state) return { state, next: now + 86_400 };
    if (now - state.at < GAP_RETRY_S) return { state, next: state.at + GAP_RETRY_S };
    const earliest = siteHourStart(addDays(dayAt(now, zone), 1 - GAP_MAX_DAYS), 0, zone);
    const gap = { ...state, from: Math.max(state.from, earliest) };
    if (gap.to <= gap.from || now > gap.until) return { state: null, next: now + 86_400 };
    const want = Math.max(1, Math.floor((gap.to - gap.from) / FRAME_S) - 1);
    const have = sql.one<{ n: number }>("SELECT COUNT(*) AS n FROM samples WHERE ts > ? AND ts < ?", gap.from, gap.to)!.n;
    if (have >= want * FILLED) return { state: null, next: now + 86_400 };
    await history.importDays(dayAt(gap.from, zone), dayAt(gap.to, zone)).catch((e) => console.warn("Gap refill failed", e));
    return { state: { ...gap, at: now }, next: now + GAP_RETRY_S };
  },
};
