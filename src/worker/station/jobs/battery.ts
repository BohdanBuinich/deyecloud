/* Battery health from stored samples, every six hours. The model (shared/battery.ts)
   works on five-minute readings, so the first sample of each five minutes is used.
   Rated capacity comes from the primary inverter's BMS (Ah) and the battery voltage
   measured at mid charge. A state of health is claimed only when exactly one
   inverter has shown battery current and it is the one rated: samples describe the
   station, so on a multi-inverter site a per-pack figure would be fiction. */
import { batteryHealth, sohIdentity } from "../../../shared/battery";
import { batterySerials, readDevice } from "../device";
import type { Sql } from "../sql";
import type { Job } from "./types";

const DAYS = 60;
const DAY = 86_400;

export function analyseBattery(sql: Sql, now: number, zone: string) {
  const points = sql.all<{ ts: number; p: number | null; soc: number | null }>(
    "SELECT MIN(ts) AS ts, batt_power AS p, soc FROM samples WHERE ts >= ? GROUP BY ts / 300 ORDER BY ts", now - DAYS * DAY)
    .map((r) => ({ ts: r.ts, p: r.p ?? 0, soc: r.soc }));
  const snapshot = readDevice(sql, now);
  const sn = snapshot?.sn ?? null;
  const ah = Number(snapshot?.dataList.find((x) => x.key === "BatteryRatedCapacity")?.value);
  const ratedAh = Number.isFinite(ah) && ah > 0 ? ah : null;
  const v = sn ? sql.one<{ v: number | null }>(
    `SELECT AVG(CAST(json_extract(b.value, '$.value') AS REAL)) AS v FROM device_samples, json_each(device_samples.data) AS b
     WHERE sn = ? AND ts >= ? AND json_extract(b.value, '$.key') IN ('BatteryVoltage', 'BMSVoltage')
       AND EXISTS (SELECT 1 FROM json_each(device_samples.data) s WHERE json_extract(s.value, '$.key') IN ('BMSSOC', 'SOC')
         AND CAST(json_extract(s.value, '$.value') AS REAL) BETWEEN 40 AND 60)`, sn, now - 30 * DAY)?.v ?? null : null;
  const nominalV = v && v > 10 ? Math.round(v * 10) / 10 : null;
  const ratedKwh = ratedAh && nominalV ? Math.round(ratedAh * nominalV / 100) / 10 : null;
  const known = batterySerials(sql);
  const id = sohIdentity(sn, known);
  const h = batteryHealth(points, id.ok ? ratedKwh : null, DAYS, zone);
  return h && { ...h, soh: id.ok ? h.soh : null, ambiguous: !id.ok, identity: id.ok ? "ok" : id.reason, inverters: known.length,
    ratedAh, nominalV, sn, lastEstimateDay: h.trend.length ? h.trend[h.trend.length - 1].day : null };
}

export type BatteryAnalysis = ReturnType<typeof analyseBattery>;
type State = { data: BatteryAnalysis; at: number } | null;

export const batteryJob: Job<State> = {
  name: "battery",
  initial: null,
  async run({ sql, now, zone }) {
    return { state: { data: analyseBattery(sql, now, zone), at: now }, next: now + 6 * 3600 };
  },
};
