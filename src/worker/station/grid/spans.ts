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
import type { GridSpan } from "../../../shared/contract";
import { FLOW_W, gridMinutes, spans, type Sample } from "../../../shared/power";
import { addDays, dayAt, dayBounds, daysBetween } from "../../../shared/siteTime";
import { replaceGridMinutes } from "../storage/daily";
import { SAMPLE_COLUMNS } from "../storage/samples";
import type { Sql } from "../storage/sql";

interface Row {
  start: number;
  end: number;
  on_grid: number;
}

/** SQL form of "gridOn() is not null". */
const DECISIVE = `(grid_v IS NOT NULL OR ABS(grid_power) > ${FLOW_W} OR batt_power > ${FLOW_W} OR batt_power < -${FLOW_W})`;

const toSpan = (r: Row): GridSpan => ({ from: r.start, to: r.end, on: r.on_grid === 1 });

/** Spans reaching past a time (bound three times): spans never overlap, so these are the
 *  last one to start at or before it and every later one, found through the key rather
 *  than by reading the whole history. */
const REACHING = "start >= COALESCE((SELECT MAX(start) FROM grid_spans WHERE start <= ?), ?) AND end > ?";

/** Known grid state from `from` on, oldest first; the first span may start before it. */
export const spansFrom = (sql: Sql, from: number): GridSpan[] =>
  sql.all<Row>(`SELECT * FROM grid_spans WHERE ${REACHING} ORDER BY start`, from, from, from).map(toSpan);

/** The newest spans, newest first. */
export const newestSpans = (sql: Sql, limit: number): GridSpan[] =>
  sql.all<Row>("SELECT * FROM grid_spans ORDER BY start DESC LIMIT ?", limit).map(toSpan);

/** Rebuilds the spans from `fromTs` with the newest sample holding until `now`.
 *  Returns the station days whose outage minutes it recomputed. */
export function replayGrid(sql: Sql, fromTs: number, now: number, zone: string): string[] {
  return sql.tx(() => {
    const anchor = sql.one<{ ts: number }>(
      `SELECT ts FROM samples WHERE ts < ? AND ${DECISIVE} ORDER BY ts DESC LIMIT 1`,
      fromTs,
    );
    const cut = anchor?.ts ?? fromTs;
    const rows = sql.all<Sample>(`SELECT ${SAMPLE_COLUMNS} FROM samples WHERE ts >= ? ORDER BY ts`, cut);
    const fresh: GridSpan[] = spans(rows, now).filter((s): s is GridSpan => s.on != null);

    let deleteFrom = cut;
    const before = anchor && sql.one<Row>("SELECT * FROM grid_spans WHERE start < ? ORDER BY start DESC LIMIT 1", cut);
    const covering = before && before.end >= cut ? before : null;
    if (covering) {
      if (fresh[0]?.from === cut && fresh[0].on === (covering.on_grid === 1)) {
        fresh[0].from = covering.start;
        deleteFrom = covering.start;
      } else sql.run("UPDATE grid_spans SET end = ? WHERE start = ?", cut, covering.start);
    }
    const oldEnd =
      sql.one<{ end: number | null }>("SELECT MAX(end) AS end FROM grid_spans WHERE start >= ?", deleteFrom)?.end ??
      cut;
    sql.run("DELETE FROM grid_spans WHERE start >= ?", deleteFrom);
    for (const s of fresh)
      sql.run("INSERT INTO grid_spans (start, end, on_grid) VALUES (?, ?, ?)", s.from, s.to, s.on ? 1 : 0);

    const last = Math.max(oldEnd, fresh[fresh.length - 1]?.to ?? cut);
    const days = daysBetween(dayAt(cut, zone), addDays(dayAt(Math.max(last - 1, cut), zone), 1));
    for (const day of days) rollUp(sql, day, zone);
    return days;
  });
}

/** Writes a day's minutes without mains and minutes of known state, from its spans. */
function rollUp(sql: Sql, day: string, zone: string) {
  const [from, to] = dayBounds(day, zone);
  const { out, known } = gridMinutes(clipped(sql, from, to), from, to);
  replaceGridMinutes(sql, { day, outage_min: out, known_min: known });
}

function clipped(sql: Sql, from: number, to: number): GridSpan[] {
  return sql
    .all<Row>(`SELECT * FROM grid_spans WHERE ${REACHING} AND start < ? ORDER BY start`, from, from, from, to)
    .map(toSpan)
    .map((s) => ({ ...s, from: Math.max(s.from, from), to: Math.min(s.to, to) }));
}

/** Known grid state inside a station day, clipped to it. */
export function dayGrid(sql: Sql, day: string, zone: string): GridSpan[] {
  return clipped(sql, ...dayBounds(day, zone));
}
