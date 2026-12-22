/* The grid and battery now, for the live status: whether mains is there and since when, and
   the battery draw the forecast counts with. */
import type { Power } from "../../../shared/contract";
import { socNear } from "../storage/samples";
import type { Sql } from "../storage/sql";
import { newestSpans } from "./spans";

/** A stretch broken by an unknown gap longer than this starts again ("since" when). */
const SINCE_BRIDGE_S = 30 * 60;
const AVG_WINDOW_S = 15 * 60;
const HIGH_WINDOW_S = 60 * 60;

/** Where the newest run of one grid state began: spans of the same state with gaps
 *  under SINCE_BRIDGE_S between them count as one. Reads 20 spans, more only if needed. */
function runStart(sql: Sql): { on: boolean; since: number } | null {
  for (const limit of [20, 500]) {
    const [last, ...earlier] = newestSpans(sql, limit);
    if (!last) return null;
    let since = last.from;
    let ended = false;
    for (const s of earlier) {
      if (s.on !== last.on || since - s.to > SINCE_BRIDGE_S) { ended = true; break; }
      since = s.from;
    }
    if (ended || earlier.length < limit - 1 || limit === 500) return { on: last.on, since };
  }
  return null;
}

/** Battery draw for the forecast: the 15-minute average, and off mains also the high
 *  draw of the last hour (the 90th percentile of its discharging samples). */
function batteryDraw(sql: Sql, now: number, offMains: boolean): { avg: number | null; high: number | null } {
  if (!offMains) {
    const avg = sql.one<{ w: number | null }>("SELECT AVG(batt_power) AS w FROM samples WHERE ts > ? AND batt_power IS NOT NULL", now - AVG_WINDOW_S)?.w ?? null;
    return { avg, high: null };
  }
  const rows = sql.all<{ ts: number; w: number }>("SELECT ts, batt_power AS w FROM samples WHERE ts > ? AND batt_power IS NOT NULL", now - HIGH_WINDOW_S);
  const recent = rows.filter((r) => r.ts > now - AVG_WINDOW_S);
  const avg = recent.length ? recent.reduce((a, r) => a + r.w, 0) / recent.length : null;
  const draws = rows.map((r) => r.w).filter((w) => w > 0).sort((x, y) => x - y);
  const high = draws.length ? draws[Math.min(draws.length - 1, Math.floor(draws.length * 0.9))] : null;
  return { avg, high };
}

export function powerSummary(sql: Sql, now: number, alarms: { level: number }[]): Power {
  const run = runStart(sql);
  const draw = batteryDraw(sql, now, run?.on === false);
  return {
    at: now, on: run?.on ?? null, since: run?.since ?? null, sinceSoc: run ? socNear(sql, run.since) : null,
    avgBattW: draw.avg, highBattW: draw.high,
    fault: alarms.some((a) => Number(a.level) >= 2), alerts: alarms.length,
  };
}
