/* One collection: read Deye, then store the reading in one transaction.

   `fetchReading` asks Deye for the live station and inverter readings every time,
   and for the device inventory (hourly), the alarm list and today's energy totals
   (every five minutes) only when the cached copy is old. `applyReading` decides and
   writes; a reading with a stale timestamp only marks the station frozen. */
import type { DeviceSnapshot, DeyeAlert, Reading } from "../../../shared/contract";
import { freshness, isObservationTime } from "../../../shared/freshness";
import { dayAt } from "../../../shared/siteTime";
import type { Deye } from "../../deye/client";
import { dayTotals, type DayEnergy } from "../../deye/history";
import {
  deviceInventory, deviceLatest, stationAlerts, stationLatest,
  type DeviceIdentity, type DeviceReport, type StationLatest,
} from "../../deye/live";
import { deviceChannels } from "../device/channels";
import { buildSnapshot, monitoredDevices, storeSnapshot } from "../device/snapshot";
import { storeTrends } from "../device/trends";
import { mergeEnergy } from "../storage/daily";
import { mergeSample, newestSampleAt, sampleMinute } from "../storage/samples";
import type { Sql } from "../storage/sql";
import { observation, type Observation } from "./observation";

/** Inverter history (every measure point) is stored this often. */
const TREND_EVERY_S = 15 * 60;
const INVENTORY_TTL_S = 3600, ALARMS_TTL_S = 5 * 60, ENERGY_TTL_S = 5 * 60;
/** Alarms are read over this window, so a long-running fault stays known. */
const ALARM_LOOKBACK_S = 180 * 86_400;

export interface Fetched {
  station: StationLatest | null;
  stationError: unknown;
  device: DeviceSnapshot | null;
  /** Reports of every monitored inverter, only when inverter history is due. */
  trendReports: DeviceReport[];
  energy: DayEnergy | null;
}

interface Health {
  last_trend_at: number | null; inventory: string | null; inventory_at: number | null;
  alarms: string | null; alarms_at: number | null; energy_at: number | null;
}

const parse = <T>(json: string | null): T | null => (json ? JSON.parse(json) as T : null);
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
  const reports = (await deviceLatest(deye, serials)).filter((r) => isObservationTime(r.at, now) && r.points.length);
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
    due(h.energy_at, ENERGY_TTL_S, now) ? dayTotals(deye, day).catch(() => null)
      .finally(() => { sql.run("UPDATE health SET energy_at = ?", now); }) : null,
  ]);
  return { station: station.data, stationError: station.error, device: device.snapshot, trendReports: device.reports, energy };
}

export interface Applied {
  observedAt: number | null;
  /** The minute this reading was stored at, or null when it was too old to store. */
  sampleTs: number | null;
  /** The newest sample stored before this collection. */
  previousTs: number | null;
}

/** Keeps the newest reading; an older one never replaces it. */
function storeReading(sql: Sql, o: Observation, at: number): void {
  sql.run(`INSERT INTO reading (id, observed_at, soc, batt_power, use_power, grid_power, grid_v) VALUES (1, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET observed_at = excluded.observed_at, soc = excluded.soc, batt_power = excluded.batt_power,
      use_power = excluded.use_power, grid_power = excluded.grid_power, grid_v = excluded.grid_v
    WHERE excluded.observed_at >= reading.observed_at`,
  at, o.soc, o.battPower, o.usePower, o.gridPower, o.gridV);
}

/** Stores a collection. Throws the station error when neither source gave a usable reading. */
export function applyReading(sql: Sql, f: Fetched, now: number): Applied {
  const o = observation(f.station, f.device, now);
  const { observedAt } = o;
  if (f.stationError && observedAt == null) throw f.stationError;
  return sql.tx(() => {
    sql.run("UPDATE health SET last_poll_ok = ?, last_error = NULL, last_error_at = NULL", now);
    if (f.device) storeSnapshot(sql, f.device);
    if (storeTrends(sql, f.trendReports, now)) sql.run("UPDATE health SET last_trend_at = ?", now);
    if (f.energy) mergeEnergy(sql, f.energy);
    const previousTs = newestSampleAt(sql);
    if (observedAt != null) storeReading(sql, o, observedAt);
    if (observedAt == null || freshness(observedAt, now) !== "current") {
      sql.run("UPDATE health SET frozen_since = COALESCE(frozen_since, ?)", observedAt ?? now);
      return { observedAt, sampleTs: null, previousTs };
    }
    sql.run("UPDATE health SET frozen_since = NULL");
    const ts = sampleMinute(observedAt);
    mergeSample(sql, { ts, gen_power: o.genPower, use_power: o.usePower, grid_power: o.gridPower, batt_power: o.battPower, soc: o.soc, grid_v: o.gridV });
    return { observedAt, sampleTs: ts, previousTs };
  });
}

export const readReading = (sql: Sql): Reading | null => sql.one<Reading>(`SELECT observed_at AS observedAt, soc, batt_power AS battPower,
  use_power AS usePower, grid_power AS gridPower, grid_v AS gridV FROM reading`);
