/* The inverter's stored history: every measure point, once in fifteen minutes. */
import type { DeviceHistory, TrendPoint, TrendSeries } from "../../../shared/contract";
import { DAY_S, MINUTE_S } from "../../../shared/durations";
import { isObservationTime, STALE_AFTER_S } from "../../../shared/freshness";
import { GRID_VOLTAGES } from "../../../shared/measures";
import { GRID_ON_V } from "../../../shared/power";
import { DEVICE_STATE, type DeviceReport } from "../../deye/inverter";
import { sampleMinute } from "../storage/samples";
import type { Sql } from "../storage/sql";
import { learnChannels, liveChannels } from "./channels";

export const DEVICE_RETENTION_DAYS = 180;
/** One row is stored in each stretch of this length. */
export const TREND_EVERY_S = 15 * MINUTE_S;

/** Stores one history row, unless there is one of that time; returns how many were stored. */
export const addTrend = (sql: Sql, sn: string, ts: number, data: string): number =>
  sql.run("INSERT INTO device_samples (sn, ts, data) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", sn, ts, data);

/** Stores the history row of every fresh report and the channels it shows. Returns rows stored. */
export function storeTrends(sql: Sql, reports: DeviceReport[], now: number): number {
  let stored = 0;
  for (const { sn, at, state, points } of reports) {
    if (at == null || now - at > STALE_AFTER_S || !isObservationTime(at, now) || state === DEVICE_STATE.offline)
      continue;
    stored += addTrend(sql, sn, sampleMinute(at), JSON.stringify(points));
    learnChannels(sql, sn, liveChannels(points, at));
  }
  return stored;
}

const TARGET_POINTS = 240;
const GRID_KEYS = GRID_VOLTAGES.map((key) => `'${key}'`).join(", ");

/** Inverter history of `keys` over `days`, averaged per bucket (15 min or wider for ~240 points). */
export function readTrends(sql: Sql, sn: string, keys: string[], days: number, now: number): DeviceHistory {
  const from = now - days * DAY_S;
  const bucket = Math.max(1, Math.ceil((days * DAY_S) / TARGET_POINTS / TREND_EVERY_S)) * TREND_EVERY_S;
  // Every k-th 15-minute row, so json_each never walks more than about 30 days of rows.
  const stride = Math.max(1, Math.ceil(days / 30));
  const rows = sql.all<{
    b: number;
    k: string;
    avg: number;
    min: number;
    max: number;
    min_on: number | null;
    unit: string | null;
  }>(
    `WITH measurements AS (
       SELECT (ts / CAST(? AS INTEGER)) * ? AS b, json_extract(j.value, '$.key') AS k,
         CAST(json_extract(j.value, '$.value') AS REAL) AS reading, json_extract(j.value, '$.unit') AS unit
       FROM device_samples, json_each(device_samples.data) AS j
       WHERE sn = ? AND ts BETWEEN ? AND ? AND ((ts / ${TREND_EVERY_S}) % ?) = 0
         AND json_extract(j.value, '$.key') IN (${keys.map(() => "?").join(",")})
         AND CASE WHEN json_valid(json_extract(j.value, '$.value')) THEN json_type(json_extract(j.value, '$.value')) IN ('integer', 'real') ELSE 0 END
     )
     SELECT b, k, AVG(reading) AS avg, MIN(reading) AS min, MAX(reading) AS max, MAX(unit) AS unit,
       MIN(CASE WHEN k IN (${GRID_KEYS}) AND reading >= ${GRID_ON_V} THEN reading END) AS min_on
     FROM measurements GROUP BY b, k ORDER BY b`,
    bucket,
    bucket,
    sn,
    from,
    now,
    stride,
    ...keys,
  );
  const series: Record<string, TrendSeries> = Object.fromEntries(keys.map((k) => [k, { unit: null, points: [] }]));
  for (const r of rows) {
    const s = series[r.k];
    if (!s) continue;
    s.unit ??= r.unit || null;
    const point: TrendPoint = { t: r.b, avg: Math.round(r.avg * 100) / 100, min: r.min, max: r.max };
    if (GRID_VOLTAGES.includes(r.k)) point.minOn = r.min_on;
    s.points.push(point);
  }
  return { sn, days, bucketSeconds: bucket, from, to: now, series };
}
