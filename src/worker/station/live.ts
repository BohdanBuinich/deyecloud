/* What open dashboards receive. A socket gets a `snapshot` (with the server's build) when
   it connects or asks to resync, a `tick` after every collection (status, the samples stored from that minute
   on, and today's grid spans), and a `day` when stored history of today changed. */
import { BUILD } from "../../shared/build";
import type { BuildingReading } from "../../shared/buildingStatus";
import type { Sample } from "../../shared/power";
import { dayAt } from "../../shared/siteTime";
import { readReading } from "./collect";
import type { StationEnv } from "./config";
import { readDevice } from "./device";
import { dayGrid, powerSummary, type BuildingPower, type GridSpan } from "./grid";
import { readDay, readDayPoints, readTotals, type Day } from "./history";
import { readBatteryConfig, readBatteryHealth } from "./jobs";
import { readSettings } from "./settings";
import type { Sql } from "./sql";

export interface Status {
  reading: BuildingReading | null;
  power: BuildingPower;
  battery: { capKwh: number | null; floorSoc: number | null };
  lowSoc: number;
  station: { name: string | null; address: string | null };
  /** When this status was built (unix s): pages judge freshness on the server's clock. */
  serverTime: number;
}

export type LiveMessage =
  | { type: "snapshot"; build: string; status: Status; day: Day }
  | { type: "day"; status: Status; day: Day }
  | { type: "tick"; status: Status; date: string; points: Sample[]; grid: GridSpan[]; totals: Day["totals"] };

export interface LiveHub {
  /** Accepts a WebSocket upgrade request. */
  accept(request: Request): Response;
  broadcast(message: LiveMessage): void;
}

export function buildStatus(sql: Sql, env: StationEnv, now: number): Status {
  const settings = readSettings(sql);
  const health = readBatteryHealth(sql);
  const config = readBatteryConfig(sql);
  return {
    reading: readReading(sql),
    power: powerSummary(sql, now, readDevice(sql, now)?.alarms?.active ?? []),
    battery: { capKwh: settings.capKwh ?? health?.capKwh ?? health?.ratedKwh ?? null, floorSoc: config?.shutdown ?? health?.floorSoc ?? null },
    lowSoc: settings.lowSoc,
    station: { name: env.BUILDING_NAME || null, address: env.BUILDING_ADDRESS || null },
    serverTime: now,
  };
}

/** On connect and on resync; names the server's build so an outdated page can reload. */
export const snapshotMessage = (sql: Sql, env: StationEnv, zone: string, now: number) =>
  ({ type: "snapshot" as const, build: BUILD, status: buildStatus(sql, env, now), day: readDay(sql, dayAt(now, zone), zone) });

export const dayMessage = (sql: Sql, env: StationEnv, zone: string, now: number) =>
  ({ type: "day" as const, status: buildStatus(sql, env, now), day: readDay(sql, dayAt(now, zone), zone) });

/** After a collection: samples of today from `fromTs` on, today's grid and totals. */
export function tickMessage(sql: Sql, env: StationEnv, zone: string, now: number, fromTs: number) {
  const date = dayAt(now, zone);
  return { type: "tick" as const, status: buildStatus(sql, env, now), date, points: readDayPoints(sql, date, zone, fromTs),
    grid: dayGrid(sql, date, zone), totals: readTotals(sql, date) };
}
