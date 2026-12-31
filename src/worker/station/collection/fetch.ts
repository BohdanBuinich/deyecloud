/* What one collection asks Deye for. The inverter's own reading comes first and is enough
   when it is recent and whole; the station's figures are asked for only to fill in for it.
   The rest changes slowly and is asked for when the stored copy is old. */
import type { DeviceSnapshot, DeyeAlert } from "../../../shared/contract";
import { HOUR_S } from "../../../shared/durations";
import { isObservationTime } from "../../../shared/freshness";
import { dayAt } from "../../../shared/siteTime";
import type { Deye } from "../../deye/client";
import { dayTotals, type DayEnergy } from "../../deye/history";
import { latestReports, type DeviceReport } from "../../deye/inverter";
import {
  ALARM_RANGE_S,
  stationAlarms,
  stationDevices,
  stationLatest,
  type DeviceIdentity,
  type StationLatest,
} from "../../deye/station";
import { errorText } from "../../errorText";
import { deviceChannels } from "../device/channels";
import { buildSnapshot, monitoredDevices } from "../device/snapshot";
import type { Sql } from "../storage/sql";
import { inverterSuffices } from "./observation";

/** How long a stored copy is good for. */
const DEVICES_FOR_S = HOUR_S,
  ALARMS_FOR_S = 5 * 60,
  ENERGY_FOR_S = 5 * 60;
/** Inverter history (every measure point) is stored this often. */
const TREND_EVERY_S = 15 * 60;

interface FetchContext {
  deye: Deye;
  sql: Sql;
  now: number;
  zone: string;
  nominal: { v?: number; hz?: number };
}

export interface Fetched {
  device: DeviceSnapshot | null;
  /** Null when the inverter's reading was enough, or Deye gave none. */
  station: StationLatest | null;
  /** Why the last source asked gave nothing. */
  error: unknown;
  /** Reports of every monitored inverter, only when inverter history is due. */
  trendReports: DeviceReport[];
  energy: DayEnergy | null;
}

interface Kept {
  last_trend_at: number | null;
  inventory: string | null;
  inventory_at: number | null;
  alarms: string | null;
  alarms_at: number | null;
  energy_at: number | null;
}

const due = (at: number | null, every: number, now: number) => at == null || now - at >= every;
const parse = <T>(json: string | null): T | null => (json ? (JSON.parse(json) as T) : null);

export async function fetchReading(ctx: FetchContext): Promise<Fetched> {
  const kept = ctx.sql.one<Kept>("SELECT * FROM health")!;
  const [reading, energy] = await Promise.all([fetchSources(ctx, kept), fetchEnergy(ctx, kept)]);
  return { ...reading, energy };
}

async function fetchSources(ctx: FetchContext, kept: Kept): Promise<Omit<Fetched, "energy">> {
  let error: unknown = null;
  const { device, trendReports } = await fetchInverter(ctx, kept).catch((e: unknown) => {
    error = e;
    console.warn("Inverter not read", errorText(e));
    return { device: null, trendReports: [] };
  });
  if (inverterSuffices(device, ctx.now)) return { device, trendReports, station: null, error: null };
  const station = await stationLatest(ctx.deye).catch((e: unknown) => {
    error = e;
    return null;
  });
  return { device, trendReports, station, error };
}

async function fetchInverter(ctx: FetchContext, kept: Kept): Promise<Pick<Fetched, "device" | "trendReports">> {
  const { deye, sql, now, nominal } = ctx;
  const monitored = monitoredDevices(await devices(ctx, kept)),
    primary = monitored.at(0);
  if (!primary) return { device: null, trendReports: [] };
  // A minute early: a report a few seconds late must not cost the whole next quarter.
  const trendDue = due(kept.last_trend_at, TREND_EVERY_S - 60, now);
  const reports = (await latestReports(deye, trendDue ? monitored.map(({ sn }) => sn) : [primary.sn])).filter(
    ({ at, points }) => isObservationTime(at, now) && points.length,
  );
  const report = reports.find(({ sn }) => sn === primary.sn);
  return {
    device: report
      ? buildSnapshot(primary, report, await alarms(ctx, kept), deviceChannels(sql, primary.sn), now, nominal)
      : null,
    trendReports: trendDue ? reports : [],
  };
}

async function devices({ deye, sql, now }: FetchContext, kept: Kept): Promise<DeviceIdentity[]> {
  const stored = parse<DeviceIdentity[]>(kept.inventory);
  if (stored && !due(kept.inventory_at, DEVICES_FOR_S, now)) return stored;
  let fresh: DeviceIdentity[];
  try {
    fresh = await stationDevices(deye);
  } catch (error) {
    if (!stored?.length) throw error;
    console.warn("Using the previous inventory", errorText(error));
    return stored;
  }
  sql.run("UPDATE health SET inventory = ?, inventory_at = ?", JSON.stringify(fresh), now);
  return fresh;
}

/** The alarm log over the longest range Deye gives, so a long-running fault stays known. */
async function alarms({ deye, sql, now }: FetchContext, kept: Kept): Promise<DeyeAlert[] | null> {
  const stored = parse<DeyeAlert[]>(kept.alarms);
  if (!due(kept.alarms_at, ALARMS_FOR_S, now)) return stored;
  try {
    const fresh = await stationAlarms(deye, now - ALARM_RANGE_S, now);
    sql.run("UPDATE health SET alarms = ?, alarms_at = ?", JSON.stringify(fresh), now);
    return fresh;
  } catch {
    return stored;
  }
}

/** Today's totals; a failed read also waits for its next turn. */
async function fetchEnergy({ deye, sql, now, zone }: FetchContext, kept: Kept): Promise<DayEnergy | null> {
  if (!due(kept.energy_at, ENERGY_FOR_S, now)) return null;
  const energy = await dayTotals(deye, dayAt(now, zone)).catch(() => null);
  // Throttle empty answers here. Successful totals and their timestamp commit together.
  if (!energy) sql.run("UPDATE health SET energy_at = ?", now);
  return energy;
}
