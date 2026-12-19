import { dayBounds, monthBounds } from "../shared/siteTime";
import { powerEvents, type Sample } from "../shared/power";
import type { DeviceSnapshot } from "../shared/deviceTypes";
import { isObservationTimeValid } from "../shared/freeze";
import { readBuildingReading } from "./buildingTelemetry";
import { readPower } from "./buildingPower";
import { pointValue, toSec } from "./deye";
import { stationZone, type Env } from "./env";
import { HISTORY_REV_KEY } from "./historySync";
import { readSettings } from "./settings";

const DAY_COLS = "ts, use_power, grid_power, batt_power, soc, grid_v";
const dayPoints = (env: Env, from: number, to: number) =>
  env.DB.prepare(`SELECT ${DAY_COLS} FROM samples WHERE ts>=? AND ts<? ORDER BY ts`).bind(from, to).all<Sample>();
const dayTotals = (env: Env, day: string) =>
  env.DB.prepare("SELECT gen,use,buy,sell,charge,discharge FROM daily WHERE day=?").bind(day).first();

/** A day the client keeps in memory: the samples from `after` (inclusive, so an updated
 *  newest sample is sent again), or the whole day when `after` is missing or the stored
 *  history changed since revision `rev`. */
export interface DayRequest { date: string; after: number | null; rev: string | null }

export async function readStatus(env: Env, station: string, dayRequest?: DayRequest) {
  const bounds = dayRequest ? dayBounds(dayRequest.date, stationZone(env)) : null;
  const [reading, power, meta, points, totals] = await Promise.all([
    readBuildingReading(env.DB, station),
    readPower(env.DB),
    env.DB.prepare(`SELECT k, v FROM meta WHERE k IN ('settings','batt_health_60','batt_config','station_meta3','${HISTORY_REV_KEY}')`).all(),
    bounds && dayPoints(env, Math.max(bounds[0], dayRequest!.after ?? 0), bounds[1]),
    dayRequest && dayTotals(env, dayRequest.date),
  ]);
  const m: Record<string, any> = {};
  const rev = (meta.results as { k: string; v: string }[]).find((r) => r.k === HISTORY_REV_KEY)?.v ?? "0";
  for (const r of (meta.results || []) as { k: string; v: string }[]) { try { m[r.k] = JSON.parse(r.v); } catch {} }
  let day = null;
  if (dayRequest && bounds && points) {
    const full = dayRequest.after == null || dayRequest.rev !== rev;
    const rows = full && dayRequest.after != null ? (await dayPoints(env, bounds[0], bounds[1])).results : points.results;
    day = { date: dayRequest.date, points: rows, totals, rev, full };
  }
  const settings = readSettings(m.settings);
  const health = m.batt_health_60?.data ?? null;
  const cfg = m.batt_config?.data ?? null;
  const capKwh = settings.capKwh ?? health?.capKwh ?? health?.ratedKwh ?? null;
  const floorSoc = cfg?.shutdown ?? health?.floorSoc ?? null;
  const sm = m.station_meta3 ?? null;
  return {
    reading,
    power,
    battery: { capKwh, floorSoc },
    lowSoc: settings.lowSoc,
    station: { name: env.BUILDING_NAME || null, address: env.BUILDING_ADDRESS || sm?.address || null },
    ...(day && { day }),
  };
}

// Power lost / restored over the last days (operator journal), newest first.
export async function readEvents(env: Env, days: number) {
  const from = Math.floor(Date.now() / 1000) - days * 86400;
  const { results } = await env.DB.prepare("SELECT ts, use_power, grid_power, batt_power, soc, grid_v FROM samples WHERE ts >= ? ORDER BY ts").bind(from).all<Sample>();
  return { days, events: powerEvents(results) };
}

export type HistoryRange = "day" | "month" | "year";

export async function readHistory(env: Env, range: HistoryRange, dateStr: string) {
  const y = dateStr.slice(0, 4);
  if (range === "day") {
    const [{ results }, totals] = await Promise.all([
      dayPoints(env, ...dayBounds(dateStr, stationZone(env))),
      dayTotals(env, dateStr),
    ]);
    return { range, date: dateStr, points: results, totals, source: "d1" };
  }
  if (range === "month") {
    const { results } = await env.DB.prepare("SELECT day, use, buy, charge, discharge, outage_min, known_min FROM daily WHERE day >= ? AND day < ? ORDER BY day").bind(...monthBounds(dateStr)).all();
    return { range, date: dateStr, points: results, source: "d1" };
  }
  // `days` = coverage: how many daily rows the month really has (a mid-month install, a hole).
  const { results } = await env.DB.prepare(
    `SELECT substr(day,1,7) AS month, SUM(use) use, SUM(buy) buy, SUM(charge) charge, SUM(discharge) discharge, COUNT(*) days, SUM(outage_min) outage_min, SUM(known_min) known_min FROM daily WHERE day >= ? AND day < ? GROUP BY month ORDER BY month`
  ).bind(`${y}-01-01`, monthBounds(`${y}-12`)[1]).all();
  return { range, date: dateStr, points: results, source: "d1" };
}

// Earlier versions saved some operator history only in meta. Keep it private.
export async function readArchivedDay(env: Env, day: string, station: string) {
  const key = `hist_v3_day_${day}`;
  const { results } = await env.DB.prepare("SELECT v FROM meta WHERE k IN (?,?) ORDER BY k DESC")
    .bind(`${key}_${station}`, key).all<{ v: string }>();
  const [start, end] = dayBounds(day, stationZone(env));
  const meter = (value: unknown) => pointValue(value) ?? null;
  for (const row of results) {
    try {
      const data = JSON.parse(row.v)?.data;
      if (data?.date !== day || data.source !== "deye" || !Array.isArray(data.points)) continue;
      const points = new Map<number, Sample>();
      for (const p of data.points) {
        const ts = toSec(p?.ts);
        if (ts == null || ts < start || ts >= end) continue;
        points.set(ts, { ts, use_power: meter(p.use_power), grid_power: meter(p.grid_power), batt_power: meter(p.batt_power), soc: meter(p.soc) });
      }
      if (!points.size) continue;
      const t = data.totals;
      const totals = t ? { use: meter(t.use), buy: meter(t.buy), charge: meter(t.charge), discharge: meter(t.discharge) } : null;
      return { points: [...points.values()].sort((a, b) => a.ts - b.ts), totals };
    } catch { /* A malformed cache entry does not replace stored data. */ }
  }
  return null;
}

const DEVICE_HISTORY_TARGET_POINTS = 240;
export async function readTrends(env: Env, sn: string, days: number, keys: string[]) {
  const now = Math.floor(Date.now() / 1000);
  const from = now - days * 86400;
  const bucket = Math.max(900, Math.ceil((days * 86400) / DEVICE_HISTORY_TARGET_POINTS / 900) * 900);
  // keep every k-th 15-min row so json_each never walks more than ~30 days' worth
  const stride = Math.max(1, Math.ceil(days / 30));
  const ph = keys.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT (ts / ?) * ? AS b, json_extract(j.value, '$.key') AS k,
            AVG(CAST(json_extract(j.value, '$.value') AS REAL)) AS avg,
            MIN(CAST(json_extract(j.value, '$.value') AS REAL)) AS min,
            MAX(CAST(json_extract(j.value, '$.value') AS REAL)) AS max,
            MAX(json_extract(j.value, '$.unit')) AS unit
     FROM device_samples, json_each(device_samples.data) AS j
     WHERE device_samples.sn = ? AND ts >= ? AND ((ts / 900) % ?) = 0 AND json_extract(j.value, '$.key') IN (${ph})
       AND CASE WHEN json_valid(json_extract(j.value, '$.value'))
           THEN json_type(json_extract(j.value, '$.value')) IN ('integer','real') ELSE 0 END
     GROUP BY b, k ORDER BY b`
  ).bind(bucket, bucket, sn, from, stride, ...keys).all<{ k: string; b: number; avg: number; min: number; max: number; unit: string | null }>();
  const series: Record<string, { unit: string | null; points: { t: number; avg: number; min: number; max: number }[] }>
    = Object.fromEntries(keys.map((key) => [key, { unit: null, points: [] }]));
  for (const r of results) {
    const sr = series[r.k]; if (!sr) continue;
    if (r.unit && !sr.unit) sr.unit = r.unit;
    sr.points.push({ t: r.b, avg: Math.round(r.avg * 100) / 100, min: r.min, max: r.max });
  }
  return { sn, days, bucketSeconds: bucket, from, to: now, series };
}

export async function readDevice(env: Env): Promise<DeviceSnapshot | null> {
  const row = await env.DB.prepare("SELECT v FROM meta WHERE k='device_cache'").first<{ v: string }>();
  if (!row) return null;
  try {
    const data = JSON.parse(row.v).data as DeviceSnapshot | undefined;
    const collectionTime = toSec(data?.collectionTime);
    if (!data || !isObservationTimeValid(collectionTime, Date.now() / 1000)) return null;
    const availability = data.availability && { status: data.availability.status };
    return { ...data, collectionTime, availability };
  } catch { return null; }
}
