/* Battery wear, once a day, from the last 60 days of samples.

   The rating comes from the inverter's BMS (Ah) and the battery voltage at mid charge.
   Samples describe the station, not one pack, so the pack is rated only when this
   inverter is the only one that has ever shown battery current. */
import type { BatteryHealth } from "../../../shared/contract";
import { batteryHealth, type BatteryPoint } from "../batteryHealth";
import { batterySerials } from "../device/channels";
import { midChargeVoltage } from "../device/midCharge";
import { readDevice } from "../device/snapshot";
import type { Sql } from "../storage/sql";
import { readJob } from "./store";
import type { Job } from "./types";

const DAYS = 60;
const DAY_S = 86_400, BUCKET_S = 300;

/** The first sample of every five minutes. Picked here rather than with GROUP BY, whose
 *  temporary b-tree reads every row again. */
function thinnedPoints(sql: Sql, from: number): BatteryPoint[] {
  let bucket = -1;
  return sql.all<BatteryPoint>("SELECT ts, COALESCE(batt_power, 0) AS p, soc FROM samples WHERE ts >= ? ORDER BY ts", from).filter(({ ts }) => {
    const first = Math.floor(ts / BUCKET_S) !== bucket;
    bucket = Math.floor(ts / BUCKET_S);
    return first;
  });
}

function ratedCapacity(sql: Sql, now: number): number | null {
  const inverter = readDevice(sql, now);
  if (!inverter || batterySerials(sql).join() !== inverter.sn) return null;
  const ah = Number(inverter.dataList.find((p) => p.key === "BatteryRatedCapacity")?.value);
  const volts = midChargeVoltage(sql, inverter.sn);
  return ah > 0 && volts ? Math.round(ah * volts / 100) / 10 : null;
}

export const analyseBattery = (sql: Sql, now: number, zone: string): BatteryHealth | null =>
  batteryHealth(thinnedPoints(sql, now - DAYS * DAY_S), ratedCapacity(sql, now), DAYS, zone);

export const batteryJob: Job<BatteryHealth | null> = {
  name: "battery",
  initial: null,
  run: async ({ sql, now, zone }) => ({ state: analyseBattery(sql, now, zone), next: now + DAY_S }),
};

/** The latest analysis, or null before the first one. */
export const readBatteryHealth = (sql: Sql): BatteryHealth | null => readJob<BatteryHealth>(sql, batteryJob.name)?.state ?? null;
