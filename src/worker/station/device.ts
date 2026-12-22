/* The inverter: its latest snapshot, its stored history and the battery channels it
   has shown to be wired.

   A `BatteryCurrentN` point that has never carried current is a placeholder of the
   inverter model; one that has is a real channel. A channel, once known, stays known,
   and only a fresh reading from an online inverter can teach one. */
import type { DeviceHistory, DeviceSnapshot, DeyeAlert, TrendPoint, TrendSeries } from "../../shared/contract/device";
import { isObservationTime, STALE_AFTER_S } from "../../shared/freshness";
import { GRID_ON_V } from "../../shared/power";
import type { DeviceIdentity, DeviceReport } from "../deye/live";
import type { Sql } from "./storage/sql";

const DAY = 86_400;
export const DEVICE_RETENTION_DAYS = 180;
const OFFLINE = 3;
const CHANNEL_LIVE_A = 1;
/** Weight of one mid-charge report in the running voltage: about two days of them at 15 minutes. */
const MID_V_WEIGHT = 1 / 48;

/** The pack voltage of a report taken between 40 and 60 % charge, or null. */
function midChargeV(points: DeviceReport["points"]): number | null {
  const value = (keys: string[]) => points.filter((p) => keys.includes(p.key)).map((p) => Number(p.value)).filter(Number.isFinite);
  const soc = value(["BMSSOC", "SOC"])[0];
  if (soc == null || soc < 40 || soc > 60) return null;
  const volts = value(["BatteryVoltage", "BMSVoltage"]).filter((v) => v > 10 && v < 100);
  return volts.length ? volts.reduce((a, b) => a + b, 0) / volts.length : null;
}

/** The battery voltage at mid charge, as reports showed it lately. */
export const midChargeVoltage = (sql: Sql, sn: string): number | null =>
  sql.one<{ mid_v: number | null }>("SELECT mid_v FROM device WHERE sn = ?", sn)?.mid_v ?? null;

/** The inverters to monitor, primary first. A station without inverter types monitors every non-collector. */
export function monitoredDevices(inventory: DeviceIdentity[]): DeviceIdentity[] {
  const inverters = inventory.filter((d) => /INVERTER|HYBRID|STORAGE|PCS/i.test(d.type));
  return inverters.length ? inverters : inventory.filter((d) => d.type !== "COLLECTOR");
}

export function buildSnapshot(device: DeviceIdentity, report: DeviceReport, alarms: DeyeAlert[] | null, channels: number[],
  now: number, nominal: { v?: number; hz?: number }): DeviceSnapshot {
  const at = report.at!;
  const offline = report.state === OFFLINE || device.connected === false;
  const stale = now - at > STALE_AFTER_S;
  const confirmed = report.state === 1 || report.state === 2 || device.connected === true;
  const own = alarms?.filter((a) => !a.deviceSn || a.deviceSn === device.sn);
  return {
    sn: device.sn, type: device.type, collectionTime: at, dataList: report.points,
    online: !offline && !stale && confirmed,
    availability: { status: offline || stale ? "offline" : confirmed ? "online" : "unknown" },
    gridNominal: nominal,
    alarms: own ? {
      active: own.filter((a) => a.end == null),
      recent: own.filter((a): a is DeyeAlert & { end: number } => a.end != null && a.end >= now - 7 * DAY)
        .sort((a, b) => b.end - a.end).slice(0, 20),
    } : undefined,
    battChannelsActive: channels.length ? channels : undefined,
  };
}

/** Channels seen carrying current, by number, with the time each was last seen. */
type Channels = Record<string, number>;

function seenChannels(sql: Sql, sn: string): Channels {
  const row = sql.one<{ channels: string }>("SELECT channels FROM device WHERE sn = ?", sn);
  return row ? JSON.parse(row.channels) as Channels : {};
}

/** Adds channels to those the inverter has shown; false when they were all known as recently. */
export function learnChannels(sql: Sql, sn: string, seen: Channels): boolean {
  const known = seenChannels(sql, sn);
  const newer = Object.entries(seen).filter(([n, at]) => at > (known[n] ?? 0));
  if (!newer.length) return false;
  sql.run("INSERT INTO device (sn, channels) VALUES (?, ?) ON CONFLICT(sn) DO UPDATE SET channels = excluded.channels",
    sn, JSON.stringify({ ...known, ...Object.fromEntries(newer) }));
  return true;
}

/** The channels a report shows carrying current. */
const liveChannels = (points: DeviceReport["points"], at: number): Channels => Object.fromEntries(points.flatMap(({ key, value }) => {
  const channel = /^BatteryCurrent(\d+)$/.exec(key)?.[1];
  return channel && Math.abs(Number(value)) >= CHANNEL_LIVE_A ? [[channel, at]] : [];
}));

export const deviceChannels = (sql: Sql, sn: string): number[] =>
  Object.keys(seenChannels(sql, sn)).map(Number).filter(Number.isFinite).sort((a, b) => a - b);

/** Serials of inverters that have shown a battery channel. */
export const batterySerials = (sql: Sql): string[] =>
  sql.all<{ sn: string }>("SELECT sn FROM device WHERE channels != '{}' ORDER BY sn").map((r) => r.sn);

export function storeSnapshot(sql: Sql, snapshot: DeviceSnapshot): void {
  sql.run(`INSERT INTO device (sn, snapshot, snapshot_at) VALUES (?, ?, ?)
    ON CONFLICT(sn) DO UPDATE SET snapshot = excluded.snapshot, snapshot_at = excluded.snapshot_at
    WHERE device.snapshot_at IS NULL OR excluded.snapshot_at >= device.snapshot_at`,
  snapshot.sn, JSON.stringify(snapshot), snapshot.collectionTime);
}

/** Stores the history row of every fresh report and the channels it shows. Returns rows stored. */
export function storeTrends(sql: Sql, reports: DeviceReport[], now: number): number {
  let stored = 0;
  for (const { sn, at, state, points } of reports) {
    if (at == null || now - at > STALE_AFTER_S || at > now + 300 || state === OFFLINE) continue;
    const added = sql.run("INSERT INTO device_samples (sn, ts, data) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
      sn, Math.floor(at / 60) * 60, JSON.stringify(points));
    stored += added;
    const v = added ? midChargeV(points) : null;
    if (v != null) sql.run(`INSERT INTO device (sn, mid_v) VALUES (?, ?)
      ON CONFLICT(sn) DO UPDATE SET mid_v = COALESCE(device.mid_v + (excluded.mid_v - device.mid_v) * ?, excluded.mid_v)`, sn, v, MID_V_WEIGHT);
    learnChannels(sql, sn, liveChannels(points, at));
  }
  return stored;
}

export function readDevice(sql: Sql, now: number): DeviceSnapshot | null {
  const row = sql.one<{ snapshot: string }>("SELECT snapshot FROM device WHERE snapshot IS NOT NULL ORDER BY snapshot_at DESC LIMIT 1");
  if (!row) return null;
  try {
    const s = JSON.parse(row.snapshot) as DeviceSnapshot;
    return isObservationTime(s.collectionTime, now) ? s : null;
  } catch { return null; }
}

const TARGET_POINTS = 240;

/** Inverter history of `keys` over `days`, averaged per bucket (15 min or wider for ~240 points). */
export function readTrends(sql: Sql, sn: string, keys: string[], days: number, now: number): DeviceHistory {
  const from = now - days * DAY;
  const bucket = Math.max(900, Math.ceil(days * DAY / TARGET_POINTS / 900) * 900);
  // Every k-th 15-minute row, so json_each never walks more than about 30 days of rows.
  const stride = Math.max(1, Math.ceil(days / 30));
  const rows = sql.all<{ b: number; k: string; avg: number; min: number; max: number; min_on: number | null; unit: string | null }>(
    `WITH measurements AS (
       SELECT (ts / CAST(? AS INTEGER)) * ? AS b, json_extract(j.value, '$.key') AS k,
         CAST(json_extract(j.value, '$.value') AS REAL) AS reading, json_extract(j.value, '$.unit') AS unit
       FROM device_samples, json_each(device_samples.data) AS j
       WHERE sn = ? AND ts BETWEEN ? AND ? AND ((ts / 900) % ?) = 0
         AND json_extract(j.value, '$.key') IN (${keys.map(() => "?").join(",")})
         AND CASE WHEN json_valid(json_extract(j.value, '$.value')) THEN json_type(json_extract(j.value, '$.value')) IN ('integer', 'real') ELSE 0 END
     )
     SELECT b, k, AVG(reading) AS avg, MIN(reading) AS min, MAX(reading) AS max, MAX(unit) AS unit,
       MIN(CASE WHEN k GLOB 'GridVoltageL[123]' AND reading >= ${GRID_ON_V} THEN reading END) AS min_on
     FROM measurements GROUP BY b, k ORDER BY b`, bucket, bucket, sn, from, now, stride, ...keys);
  const series: Record<string, TrendSeries> =
    Object.fromEntries(keys.map((k) => [k, { unit: null, points: [] }]));
  for (const r of rows) {
    const s = series[r.k];
    if (!s) continue;
    s.unit ??= r.unit || null;
    const point: TrendPoint = { t: r.b, avg: Math.round(r.avg * 100) / 100, min: r.min, max: r.max };
    if (/^GridVoltageL[123]$/.test(r.k)) point.minOn = r.min_on;
    s.points.push(point);
  }
  return { sn, days, bucketSeconds: bucket, from, to: now, series };
}
