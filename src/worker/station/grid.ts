/* Grid state as stored intervals.

   `grid_spans` holds stretches of known state (mains present or not), derived from
   `samples` by the rules of `spans()` in shared/power.ts: a sample holds its state
   until the next one, at most SAMPLE_SPAN_S; an ambiguous sample keeps the state
   before it; a longer gap is unknown and not stored. The newest sample holds until
   the time of the replay.

   `replayGrid` rebuilds the spans from a point in time. It starts at the last sample
   before that point whose own reading decides the state, so its result equals a
   replay of the whole history while reading only a few rows in the live case. It
   then rolls the spans up into `daily.outage_min` / `known_min` for the days it
   touched. */
import { socAt, spans, type PowerEvent, type Sample } from "../../shared/power";
import { addDays, dayAt, dayBounds } from "../../shared/siteTime";
import type { Power } from "../../shared/contract";
import type { Sql } from "./sql";

export interface GridSpan { from: number; to: number; on: boolean }
interface Row { start: number; end: number; on_grid: number }

/** A stretch broken by an unknown gap longer than this starts again ("since" when). */
const SINCE_BRIDGE_S = 30 * 60;
const AVG_WINDOW_S = 15 * 60;
const HIGH_WINDOW_S = 60 * 60;
const FLOW_W = 30;
const SAMPLE_COLS = "ts, use_power, grid_power, batt_power, soc, grid_v";
/** SQL form of "gridOn() is not null". */
const DECISIVE = `(grid_v IS NOT NULL OR ABS(grid_power) > ${FLOW_W} OR batt_power > ${FLOW_W} OR batt_power < -${FLOW_W})`;

const toSpan = (r: Row): GridSpan => ({ from: r.start, to: r.end, on: r.on_grid === 1 });

/** Spans reaching past a time (bound three times): spans never overlap, so these are the
 *  last one to start at or before it and every later one, found through the key rather
 *  than by reading the whole history. */
const REACHING = "start >= COALESCE((SELECT MAX(start) FROM grid_spans WHERE start <= ?), ?) AND end > ?";

/** Rebuilds the spans from `fromTs` with the newest sample holding until `now`.
 *  Returns the station days whose outage minutes it recomputed. */
export function replayGrid(sql: Sql, fromTs: number, now: number, zone: string): string[] {
  return sql.tx(() => {
    const anchor = sql.one<{ ts: number }>(`SELECT ts FROM samples WHERE ts < ? AND ${DECISIVE} ORDER BY ts DESC LIMIT 1`, fromTs);
    const cut = anchor?.ts ?? fromTs;
    const rows = sql.all<Sample>(`SELECT ${SAMPLE_COLS} FROM samples WHERE ts >= ? ORDER BY ts`, cut);
    const fresh: GridSpan[] = spans(rows, now).filter((s): s is GridSpan => s.on != null);

    let deleteFrom = cut;
    const before = anchor && sql.one<Row>("SELECT * FROM grid_spans WHERE start < ? ORDER BY start DESC LIMIT 1", cut);
    const covering = before && before.end >= cut ? before : null;
    if (covering) {
      if (fresh[0]?.from === cut && fresh[0].on === (covering.on_grid === 1)) { fresh[0].from = covering.start; deleteFrom = covering.start; }
      else sql.run("UPDATE grid_spans SET end = ? WHERE start = ?", cut, covering.start);
    }
    const oldEnd = sql.one<{ end: number | null }>("SELECT MAX(end) AS end FROM grid_spans WHERE start >= ?", deleteFrom)?.end ?? cut;
    sql.run("DELETE FROM grid_spans WHERE start >= ?", deleteFrom);
    for (const s of fresh) sql.run("INSERT INTO grid_spans (start, end, on_grid) VALUES (?, ?, ?)", s.from, s.to, s.on ? 1 : 0);

    const last = Math.max(oldEnd, fresh[fresh.length - 1]?.to ?? cut);
    const days: string[] = [];
    for (let d = dayAt(Math.min(cut, fromTs), zone), end = dayAt(Math.max(last - 1, cut), zone); d <= end; d = addDays(d, 1)) days.push(d);
    for (const day of days) rollUp(sql, day, zone);
    return days;
  });
}

/** Writes a day's minutes without mains and minutes of known state, from its spans. */
function rollUp(sql: Sql, day: string, zone: string) {
  const [from, to] = dayBounds(day, zone);
  let out = 0, known = 0;
  for (const s of clipped(sql, from, to)) {
    known += s.to - s.from;
    if (!s.on) out += s.to - s.from;
  }
  sql.run(`INSERT INTO daily (day, outage_min, known_min) VALUES (?, ?, ?)
    ON CONFLICT(day) DO UPDATE SET outage_min = excluded.outage_min, known_min = excluded.known_min`,
  day, Math.round(out / 60), Math.round(known / 60));
}

function clipped(sql: Sql, from: number, to: number): GridSpan[] {
  return sql.all<Row>(`SELECT * FROM grid_spans WHERE ${REACHING} AND start < ? ORDER BY start`, from, from, from, to)
    .map((r) => ({ from: Math.max(r.start, from), to: Math.min(r.end, to), on: r.on_grid === 1 }));
}

/** Known grid state inside a station day, clipped to it. */
export function dayGrid(sql: Sql, day: string, zone: string): GridSpan[] {
  return clipped(sql, ...dayBounds(day, zone));
}

/** Charge at time `t`, from the samples around it. */
function socNear(sql: Sql, t: number): number | null {
  return socAt(sql.all<Sample>(`SELECT ${SAMPLE_COLS} FROM samples WHERE ts BETWEEN ? AND ? AND soc IS NOT NULL ORDER BY ts`,
    t - 1200, t + 1200), t);
}

export type BuildingPower = Power;

/** Where the newest run of one grid state began: spans of the same state with gaps
 *  under SINCE_BRIDGE_S between them count as one. Reads 20 spans, more only if needed. */
function runStart(sql: Sql): { on: boolean; since: number } | null {
  for (const limit of [20, 500]) {
    const spans = sql.all<Row>("SELECT * FROM grid_spans ORDER BY start DESC LIMIT ?", limit).map(toSpan);
    const last = spans[0];
    if (!last) return null;
    let since = last.from;
    let ended = false;
    for (const s of spans.slice(1)) {
      if (s.on !== last.on || since - s.to > SINCE_BRIDGE_S) { ended = true; break; }
      since = s.from;
    }
    if (ended || spans.length < limit || limit === 500) return { on: last.on, since };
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

export function powerSummary(sql: Sql, now: number, alarms: { level: number }[]): BuildingPower {
  const run = runStart(sql);
  const draw = batteryDraw(sql, now, run?.on === false);
  return {
    at: now, on: run?.on ?? null, since: run?.since ?? null, sinceSoc: run ? socNear(sql, run.since) : null,
    avgBattW: draw.avg, highBattW: draw.high,
    fault: alarms.some((a) => Number(a.level) >= 2), alerts: alarms.length,
  };
}

/** Mains lost and restored since `fromTs`, newest first. A restore carries how long mains was off. */
export function gridEvents(sql: Sql, fromTs: number): PowerEvent[] {
  const known = sql.all<Row>(`SELECT * FROM grid_spans WHERE ${REACHING} ORDER BY start`, fromTs, fromTs, fromTs).map(toSpan);
  const events: PowerEvent[] = [];
  for (let i = 1; i < known.length; i++) {
    const a = known[i - 1], b = known[i];
    if (a.on === b.on || b.from < fromTs) continue;
    events.push(b.on
      ? { at: b.from, kind: "restored", soc: socNear(sql, b.from), offMin: Math.round((a.to - a.from) / 60) }
      : { at: b.from, kind: "lost", soc: socNear(sql, b.from) });
  }
  return events.reverse();
}

