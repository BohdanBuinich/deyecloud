/* Minutes without mains per station day, computed inside D1. Same model as the
   shared `spans` + `outageMinutes`: a sample holds its state until the next one, at
   most SAMPLE_SPAN_S; an ambiguous sample keeps the state before it; the newest
   sample stands until `until`. Only one row per day crosses into the Worker. */
import { GRID_ON_V, SAMPLE_SPAN_S } from "../../shared/power";

export interface DayWindow { day: string; from: number; to: number }

const FLOW_W = 30;
const OUTAGE_CTE = `
  days AS (SELECT json_extract(value,'$.day') AS day, json_extract(value,'$.from') AS a,
    MIN(json_extract(value,'$.to'), ?3) AS b FROM json_each(?1)),
  raw AS (SELECT ts, LEAD(ts) OVER (ORDER BY ts) AS nx,
    CASE WHEN grid_v IS NOT NULL THEN grid_v >= ${GRID_ON_V}
      WHEN ABS(grid_power) > ${FLOW_W} THEN 1
      WHEN batt_power > ${FLOW_W} THEN 0
      WHEN batt_power < -${FLOW_W} THEN 1 END AS g
    FROM samples WHERE ts >= ?2 AND ts <= ?3),
  grouped AS (SELECT ts, nx, g, COUNT(g) OVER (ORDER BY ts) AS run FROM raw),
  held AS (SELECT ts, MIN(COALESCE(nx, MAX(ts, ?3)), ts + ${SAMPLE_SPAN_S}) AS e,
    FIRST_VALUE(g) OVER (PARTITION BY run ORDER BY ts) AS g FROM grouped),
  coverage AS (SELECT days.day,
    CAST(ROUND(COALESCE(SUM(CASE WHEN held.g = 0 THEN MAX(0, MIN(held.e, days.b) - MAX(held.ts, days.a)) END), 0) / 60.0) AS INTEGER) AS out,
    CAST(ROUND(COALESCE(SUM(CASE WHEN held.g IS NOT NULL THEN MAX(0, MIN(held.e, days.b) - MAX(held.ts, days.a)) END), 0) / 60.0) AS INTEGER) AS known
    FROM days LEFT JOIN held ON held.ts < days.b AND held.e > days.a GROUP BY days.day)`;

const bindings = (days: DayWindow[], until: number) =>
  [JSON.stringify(days), Math.min(...days.map((d) => d.from)) - SAMPLE_SPAN_S, until] as const;

export async function dayOutages(db: D1Database, days: DayWindow[], until: number) {
  if (!days.length) return [];
  const { results } = await db.prepare(`WITH ${OUTAGE_CTE} SELECT day, out, known FROM coverage`)
    .bind(...bindings(days, until)).all<{ day: string; out: number; known: number }>();
  const byDay = new Map(results.map((r) => [r.day, r]));
  return days.map(({ day }) => ({ day, out: byDay.get(day)?.out ?? 0, known: byDay.get(day)?.known ?? 0 }));
}

/** Store the outage minutes of `days` (rows that exist in `daily`) in one statement. */
export function outageStatement(db: D1Database, days: DayWindow[], until: number): D1PreparedStatement {
  return db.prepare(`WITH ${OUTAGE_CTE}
    UPDATE daily SET outage_min = coverage.out, known_min = coverage.known FROM coverage WHERE daily.day = coverage.day`)
    .bind(...bindings(days, until));
}
