/* The battery voltage at mid charge, which turns the BMS's amp-hours into energy. */
import type { DeviceData } from "../../../shared/contract";
import type { Sql } from "../storage/sql";

/** Weight of one report in the running voltage: about two days of them at 15 minutes. */
const WEIGHT = 1 / 48;

/** The pack voltage of a report taken between 40 and 60 % charge, or null. */
function midChargeV(points: DeviceData[]): number | null {
  const values = (...keys: string[]) => points.filter((p) => keys.includes(p.key)).map((p) => Number(p.value)).filter(Number.isFinite);
  const soc = values("BMSSOC", "SOC").at(0);
  if (soc == null || soc < 40 || soc > 60) return null;
  const volts = values("BatteryVoltage", "BMSVoltage").filter((v) => v > 10 && v < 100);
  return volts.length ? volts.reduce((a, b) => a + b, 0) / volts.length : null;
}

/** Moves the stored voltage towards what a new report shows. */
export function learnMidCharge(sql: Sql, sn: string, points: DeviceData[]): void {
  const v = midChargeV(points);
  if (v == null) return;
  sql.run(`INSERT INTO device (sn, mid_v) VALUES (?, ?)
    ON CONFLICT(sn) DO UPDATE SET mid_v = COALESCE(device.mid_v + (excluded.mid_v - device.mid_v) * ?, excluded.mid_v)`, sn, v, WEIGHT);
}

export const midChargeVoltage = (sql: Sql, sn: string): number | null =>
  sql.one<{ mid_v: number | null }>("SELECT mid_v FROM device WHERE sn = ?", sn)?.mid_v ?? null;
