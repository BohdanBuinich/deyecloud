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

export async function collectDevices(env: Env, now: number) {
  const [inventory, latestCapture] = await Promise.all([
    listDevices(env),
    env.DB.prepare("SELECT CAST(v AS INTEGER) AS at FROM meta WHERE k='last_telemetry'").first<{ at: number }>(),
  ]);
  const inverters = inventory.filter((device) => /INVERTER|HYBRID|STORAGE|PCS/i.test(device.type));
  const monitored = inverters.length ? inverters : inventory.filter((device) => device.type !== "COLLECTOR");
  const primary = monitored[0];
  if (!primary) return { snapshot: null, reports: [] };

  const recordTrends = now - (latestCapture?.at ?? 0) >= SAMPLE_INTERVAL - 60;
  const serials = recordTrends ? monitored.map((device) => device.sn) : [primary.sn];
  const { deviceDataList } = await deviceLatest(env, [...new Set(serials)]);
  const reports = deviceDataList.filter((d) => isObservationTimeValid(d.at, now) && d.points.length);
  const report = reports.filter((d) => d.sn === primary.sn).sort((a, b) => b.at! - a.at!)[0];
  if (!report) return { snapshot: null, reports: recordTrends ? reports : [] };

  const [alarms, channelRow] = await Promise.all([
    stationAlerts(env, now - 180 * DAY, now).catch(() => null),
    env.DB.prepare("SELECT v FROM meta WHERE k=?").bind(`batt_chan_seen_${primary.sn}`).first<{ v: string }>(),
  ]);
  const own = alarms?.filter((a) => !a.deviceSn || a.deviceSn === primary.sn);
  const state = report.state;
  const age = now - report.at!;
  const offline = state === 3 || primary.connected === false;
  let battChannelsActive: number[] | undefined;
  try { if (channelRow) battChannelsActive = activeChannels(JSON.parse(channelRow.v)); } catch { /* Older cache entries can be invalid. */ }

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

export async function storeTrends(db: D1Database, reports: DeviceReport[], now: number) {
  const insert = db.prepare("INSERT INTO device_samples (sn, ts, data) VALUES (?, ?, ?) ON CONFLICT(sn, ts) DO NOTHING");
  const rows: D1PreparedStatement[] = [];
  for (const { sn, at, state, points } of reports) {
    if (at == null || now - at > STALE_AFTER_S || state === 3) continue;
    const ts = Math.floor(at / 60) * 60;
    rows.push(insert.bind(sn, ts, JSON.stringify(points)));
    const channels = observedChannelActivity(points, { collectionTime: at, deviceState: state }, now, STALE_AFTER_S);
    if (!channels || !Object.keys(channels).length) continue;
    const key = `batt_chan_seen_${sn}`;
    const old = await db.prepare("SELECT v FROM meta WHERE k=?").bind(key).first<{ v: string }>();
    let seen: Record<string, number> = {};
    try { seen = old ? JSON.parse(old.v) : {}; } catch { /* Ignore corrupt history. */ }
    for (const [channel, time] of Object.entries(channels)) seen[channel] = Math.max(time, seen[channel] ?? 0);
    rows.push(db.prepare("INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(key, JSON.stringify(seen)));
  }
  if (!rows.length) return;
  rows.push(db.prepare("INSERT INTO meta (k,v) VALUES ('last_telemetry',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(now)));
  await db.batch(rows);
}
