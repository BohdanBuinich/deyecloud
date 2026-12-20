/* When a reading still describes the present. One rule for the station, the dashboard
   and the bot.

   When the logger drops off Deye Cloud, Deye keeps answering with its last reading
   (same values, same timestamp) for hours or days. So a reading counts only by the age
   of its own timestamp, never by whether that timestamp moved since the last poll, and
   a missing timestamp proves nothing. */

/** A reading older than this is not evidence about now. Deye publishes about every 3 minutes. */
export const STALE_AFTER_S = 12 * 60;
/** How far ahead of our clock a source's timestamp may be. */
export const CLOCK_TOLERANCE_S = 60;

export type Freshness = "current" | "stale" | "unavailable";

export function isObservationTime(at: number | null | undefined, now: number): at is number {
  return at != null && Number.isFinite(at) && at > 0 && at <= now + CLOCK_TOLERANCE_S;
}

export function freshness(at: number | null | undefined, now: number): Freshness {
  if (!isObservationTime(at, now)) return "unavailable";
  return now - at > STALE_AFTER_S ? "stale" : "current";
}

/** The time of a record built from several sources: the oldest contributing source
 *  bounds it, and a contributing source without a timestamp makes it unknown. */
export function observedAtOf(sources: { used: boolean; ts: number | null }[]): number | null {
  const used = sources.filter((s) => s.used);
  if (!used.length || used.some((s) => s.ts == null || !Number.isFinite(s.ts) || s.ts <= 0)) return null;
  return Math.min(...used.map((s) => s.ts!));
}
