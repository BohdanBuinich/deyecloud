import type { DeviceSnapshot } from "../shared/deviceTypes";
import { isObservationTimeValid } from "../shared/freeze";
import { activeChannels, observedChannelActivity } from "./battChannels";
import { deviceLatest, listDevices, pointValue, stationAlerts, type DeviceReport } from "./deye";
import { STALE_AFTER_S, type Env } from "./env";

const SAMPLE_INTERVAL = 15 * 60;
const DAY = 86400;
const numericRange = (raw: unknown, min: number, max: number) => {
  const n = pointValue(raw);
  return n != null && n >= min && n <= max ? n : undefined;
};

/** `lastTrendAt`: when device history was last recorded; `channels(sn)`: the stored
 *  battery-channel activity of an inverter. Both come from the tick's meta read. */
export async function collectDevices(env: Env, now: number, lastTrendAt: number | null, channels: (sn: string) => string | undefined) {
  const inventory = await listDevices(env);
  const inverters = inventory.filter((device) => /INVERTER|HYBRID|STORAGE|PCS/i.test(device.type));
  const monitored = inverters.length ? inverters : inventory.filter((device) => device.type !== "COLLECTOR");
  const primary = monitored[0];
  if (!primary) return { snapshot: null, reports: [] };

  const recordTrends = now - (lastTrendAt ?? 0) >= SAMPLE_INTERVAL - 60;
  const serials = recordTrends ? monitored.map((device) => device.sn) : [primary.sn];
  const { deviceDataList } = await deviceLatest(env, [...new Set(serials)]);
  const reports = deviceDataList.filter((d) => isObservationTimeValid(d.at, now) && d.points.length);
  const report = reports.filter((d) => d.sn === primary.sn).sort((a, b) => b.at! - a.at!)[0];
  if (!report) return { snapshot: null, reports: recordTrends ? reports : [] };

  const alarms = await stationAlerts(env, now - 180 * DAY, now).catch(() => null);
  const channelRow = channels(primary.sn);
  const own = alarms?.filter((a) => !a.deviceSn || a.deviceSn === primary.sn);
  const state = report.state;
  const age = now - report.at!;
  const offline = state === 3 || primary.connected === false;
  let battChannelsActive: number[] | undefined;
  try { if (channelRow) battChannelsActive = activeChannels(JSON.parse(channelRow)); } catch { /* Older cache entries can be invalid. */ }

  const snapshot: DeviceSnapshot = {
    sn: primary.sn, type: primary.type, collectionTime: report.at!, dataList: report.points,
    online: !offline && age <= STALE_AFTER_S && (state === 1 || state === 2 || primary.connected === true),
    availability: { status: offline || age > STALE_AFTER_S ? "offline"
      : state === 1 || state === 2 || primary.connected === true ? "online" : "unknown" },
    gridNominal: { v: numericRange(env.GRID_NOMINAL_V, 50, 1000), hz: numericRange(env.GRID_NOMINAL_HZ, 40, 70) },
    alarms: own ? { active: own.filter((a) => a.end == null), recent: own.filter((a) => a.start >= now - 7 * DAY).slice(0, 20) } : undefined,
    battChannelsActive,
  };
  return { snapshot, reports: recordTrends ? reports : [] };
}

export function snapshotStatement(db: D1Database, snapshot: DeviceSnapshot, now: number) {
  return db.prepare(`INSERT INTO meta (k,v) VALUES ('device_cache',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v
    WHERE NOT (CASE WHEN json_valid(meta.v) THEN CASE WHEN CAST(json_extract(meta.v, '$.data.collectionTime') AS INTEGER)>1e12
      THEN CAST(json_extract(meta.v, '$.data.collectionTime') AS INTEGER)/1000
      ELSE COALESCE(CAST(json_extract(meta.v, '$.data.collectionTime') AS INTEGER),0) END ELSE 0 END BETWEEN ? AND ?)`)
    .bind(JSON.stringify({ _at: now * 1000, data: snapshot }), snapshot.collectionTime + 1, now + 60);
}

/** Device history rows and the learned battery channels, for the tick's write batch. */
export function trendStatements(db: D1Database, reports: DeviceReport[], now: number, channels: (sn: string) => string | undefined): D1PreparedStatement[] {
  const insert = db.prepare("INSERT INTO device_samples (sn, ts, data) VALUES (?, ?, ?) ON CONFLICT(sn, ts) DO NOTHING");
  const rows: D1PreparedStatement[] = [];
  for (const { sn, at, state, points } of reports) {
    if (at == null || now - at > STALE_AFTER_S || state === 3) continue;
    const ts = Math.floor(at / 60) * 60;
    rows.push(insert.bind(sn, ts, JSON.stringify(points)));
    const observed = observedChannelActivity(points, { collectionTime: at, deviceState: state }, now, STALE_AFTER_S);
    if (!observed || !Object.keys(observed).length) continue;
    let seen: Record<string, number> = {};
    try { seen = JSON.parse(channels(sn) ?? "{}"); } catch { /* Ignore corrupt history. */ }
    for (const [channel, time] of Object.entries(observed)) seen[channel] = Math.max(time, seen[channel] ?? 0);
    rows.push(db.prepare("INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(`batt_chan_seen_${sn}`, JSON.stringify(seen)));
  }
  if (rows.length) rows.push(db.prepare("INSERT INTO meta (k,v) VALUES ('last_telemetry',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(now)));
  return rows;
}
