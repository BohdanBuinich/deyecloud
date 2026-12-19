/* One collection: read Deye, then store the reading in one transaction.

   `fetchReading` asks Deye for the live station and inverter readings every time,
   and for the device inventory (hourly), the alarm list and today's energy totals
   (every five minutes) only when the cached copy is old. `applyReading` decides and
   writes; a reading with a stale timestamp only marks the station frozen. */
import type { BuildingReading } from "../../shared/buildingStatus";
import type { DeviceSnapshot, DeyeAlert } from "../../shared/deviceTypes";
import { isFrozenReading, isObservationTimeValid } from "../../shared/freeze";
import { dayAt } from "../../shared/siteTime";
import {
  dayTotals, deviceInventory, deviceLatest, stationAlerts, stationLatest,
  type DayTotals, type DeviceIdentity, type DeviceReport, type StationLatest,
} from "../deye/api";
import type { Deye } from "../deye/client";
import { ALARM_LOOKBACK_S, ALARMS_TTL_S, ENERGY_TTL_S, INVENTORY_TTL_S, STALE_AFTER_S, TREND_EVERY_S } from "./constants";
import { buildSnapshot, deviceChannels, monitoredDevices, storeSnapshot, storeTrends } from "./device";
import { observation, type Observation } from "./observe";
import type { Sql } from "./sql";

export interface Fetched {
  station: StationLatest | null;
  stationError: unknown;
  device: DeviceSnapshot | null;
  /** Reports of every monitored inverter, only when inverter history is due. */
  trendReports: DeviceReport[];
  energy: { day: string; totals: DayTotals } | null;
}

interface Health {
  last_trend_at: number | null; inventory: string | null; inventory_at: number | null;
  alarms: string | null; alarms_at: number | null; energy_at: number | null;
}

const parse = <T>(s: string | null): T | null => { try { return s ? JSON.parse(s) as T : null; } catch { return null; } };
const due = (at: number | null, ttl: number, now: number) => at == null || now - at >= ttl;

async function inventory(deye: Deye, sql: Sql, h: Health, now: number): Promise<DeviceIdentity[]> {
  const cached = parse<DeviceIdentity[]>(h.inventory);
  if (cached && !due(h.inventory_at, INVENTORY_TTL_S, now)) return cached;
  const fresh = await deviceInventory(deye);
  sql.run("UPDATE health SET inventory = ?, inventory_at = ?", JSON.stringify(fresh), now);
  return fresh;
}

async function alarms(deye: Deye, sql: Sql, h: Health, now: number): Promise<DeyeAlert[] | null> {
  const cached = parse<DeyeAlert[]>(h.alarms);
  if (!due(h.alarms_at, ALARMS_TTL_S, now)) return cached;
  try {
    const fresh = await stationAlerts(deye, now - ALARM_LOOKBACK_S, now);
    sql.run("UPDATE health SET alarms = ?, alarms_at = ?", JSON.stringify(fresh), now);
    return fresh;
  } catch { return cached; }
}

async function fetchDevice(deye: Deye, sql: Sql, h: Health, now: number, nominal: { v?: number; hz?: number }) {
  const monitored = monitoredDevices(await inventory(deye, sql, h, now));
  const primary = monitored[0];
  if (!primary) return { snapshot: null, reports: [] as DeviceReport[] };
  const trendDue = due(h.last_trend_at, TREND_EVERY_S - 60, now);
  const serials = trendDue ? [...new Set(monitored.map((d) => d.sn))] : [primary.sn];
  const reports = (await deviceLatest(deye, serials)).filter((r) => isObservationTimeValid(r.at, now) && r.points.length);
  const report = reports.filter((r) => r.sn === primary.sn).sort((a, b) => b.at! - a.at!)[0];
  const snapshot = report ? buildSnapshot(primary, report, await alarms(deye, sql, h, now), deviceChannels(sql, primary.sn), now, nominal) : null;
  return { snapshot, reports: trendDue ? reports : [] };
}

export async function fetchReading(deye: Deye, sql: Sql, now: number, zone: string, nominal: { v?: number; hz?: number }): Promise<Fetched> {
  const h = sql.one<Health>("SELECT * FROM health")!;
  const day = dayAt(now, zone);
  const [station, device, energy] = await Promise.all([
    stationLatest(deye).then((data) => ({ data, error: null }), (error: unknown) => ({ data: null, error })),
    fetchDevice(deye, sql, h, now, nominal).catch(() => ({ snapshot: null, reports: [] as DeviceReport[] })),
    due(h.energy_at, ENERGY_TTL_S, now) ? dayTotals(deye, day).then(({ totals }) => {
      sql.run("UPDATE health SET energy_at = ?", now);
      return totals && { day, totals };
    }, () => null) : null,
  ]);
  return { station: station.data, stationError: station.error, device: device.snapshot, trendReports: device.reports, energy };
}

export interface Applied {
  observation: Observation;
  /** The minute this reading was stored at, or null when it was not stored (frozen). */
  sampleTs: number | null;
  /** The newest sample stored before this collection. */
  previousTs: number | null;
  frozen: boolean;
}

/** Stores a collection. Throws the station error when neither source gave a usable reading. */
export function applyReading(sql: Sql, f: Fetched, now: number, _zone: string): Applied {
  const o = observation(f.station, f.device, now);
  if (f.stationError && o.observedAt == null) throw f.stationError;
  return sql.tx(() => {
    sql.run("UPDATE health SET last_poll_ok = ?, last_error = NULL, last_error_at = NULL", now);
    if (f.device) storeSnapshot(sql, f.device);
    if (storeTrends(sql, f.trendReports, now)) sql.run("UPDATE health SET last_trend_at = ?", now);
    if (f.energy) {
      const t = f.energy.totals;
      sql.run(`INSERT INTO daily (day, gen, use, buy, sell, charge, discharge) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(day) DO UPDATE SET gen = COALESCE(excluded.gen, gen), use = COALESCE(excluded.use, use),
          buy = COALESCE(excluded.buy, buy), sell = COALESCE(excluded.sell, sell),
          charge = COALESCE(excluded.charge, charge), discharge = COALESCE(excluded.discharge, discharge)`,
      f.energy.day, t.gen, t.use, t.buy, t.sell, t.charge, t.discharge);
    }
    const previousTs = sql.one<{ ts: number | null }>("SELECT MAX(ts) AS ts FROM samples")?.ts ?? null;
    const at = o.observedAt;
    if (at != null && isObservationTimeValid(at, now)) {
      sql.run(`INSERT INTO reading (id, observed_at, soc, batt_power, use_power, grid_power, grid_v) VALUES (1, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET observed_at = excluded.observed_at, soc = excluded.soc, batt_power = excluded.batt_power,
          use_power = excluded.use_power, grid_power = excluded.grid_power, grid_v = excluded.grid_v
        WHERE excluded.observed_at >= reading.observed_at`,
      at, o.socKnown ? o.soc : null, o.battPower, o.usePower, o.gridPower, o.gridV);
    }
    if (at == null || isFrozenReading(at, now, STALE_AFTER_S).frozen) {
      sql.run("UPDATE health SET frozen_since = COALESCE(frozen_since, ?)", at ?? now);
      return { observation: o, sampleTs: null, previousTs, frozen: true };
    }
    sql.run("UPDATE health SET frozen_since = NULL");
    const ts = Math.floor(at / 60) * 60;
    sql.run(`INSERT INTO samples (ts, gen_power, use_power, grid_power, batt_power, soc, grid_v) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(ts) DO UPDATE SET gen_power = COALESCE(excluded.gen_power, gen_power), use_power = COALESCE(excluded.use_power, use_power),
        grid_power = COALESCE(excluded.grid_power, grid_power), batt_power = COALESCE(excluded.batt_power, batt_power),
        soc = COALESCE(excluded.soc, soc), grid_v = COALESCE(excluded.grid_v, grid_v)`,
    ts, o.genPower, o.usePower, o.gridPower, o.battPower, o.socKnown ? o.soc : null, o.gridV);
    return { observation: o, sampleTs: ts, previousTs, frozen: false };
  });
}

export function readReading(sql: Sql): BuildingReading | null {
  const r = sql.one<{ observed_at: number; soc: number | null; batt_power: number | null; use_power: number | null; grid_power: number | null; grid_v: number | null }>(
    "SELECT * FROM reading");
  return r && { observedAt: r.observed_at, soc: r.soc ?? 0, socKnown: r.soc != null, battPower: r.batt_power,
    usePower: r.use_power, gridPower: r.grid_power, gridV: r.grid_v };
}
