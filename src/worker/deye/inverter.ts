/* The inverter: its measure points now, and its battery settings. */
import * as v from "valibot";
import type { DeviceData } from "../../shared/contract";
import type { Deye } from "./client";
import { list, Name, Num, Seconds, Text } from "./values";

/* ── Measure points ── */

const Point = v.pipe(
  v.object({ key: Name, value: v.union([v.string(), v.number()]), unit: Text }),
  v.transform((x): DeviceData => ({ ...x, value: String(x.value) })),
);
const ReportsAnswer = v.object({
  deviceDataList: list(v.pipe(
    v.object({ deviceSn: Name, collectionTime: v.nullish(Seconds, null), deviceState: Num, dataList: list(Point) }),
    v.transform((x) => ({ sn: x.deviceSn, at: x.collectionTime, state: x.deviceState, points: x.dataList })),
  )),
});
/** The measure points of one inverter at one time. `state`: 1 online, 2 in alarm, 3 offline. */
export type DeviceReport = v.InferOutput<typeof ReportsAnswer>["deviceDataList"][number];

/** Deye answers for at most ten devices at a time. */
const DEVICES_PER_CALL = 10;

export async function latestReports(deye: Deye, serials: string[]): Promise<DeviceReport[]> {
  const reports: DeviceReport[] = [];
  for (let i = 0; i < serials.length; i += DEVICES_PER_CALL) {
    const { deviceDataList } = await deye.call("/device/latest", { deviceList: serials.slice(i, i + DEVICES_PER_CALL) }, ReportsAnswer);
    reports.push(...deviceDataList.filter(({ sn }) => serials.includes(sn)));
  }
  return reports;
}

/* ── Battery settings ── */

const Percent = v.optional(v.fallback(v.nullable(v.pipe(v.number(), v.minValue(0), v.maxValue(100))), null), null);
const BatteryAnswer = v.pipe(
  v.object({ battShutDownCapacity: Percent, battLowCapacity: Percent }),
  v.transform((x) => ({ shutdown: x.battShutDownCapacity, low: x.battLowCapacity })),
);
/** Charge levels (%) the inverter is set to: where it shuts down, where it warns. */
export type BatteryConfig = v.InferOutput<typeof BatteryAnswer>;

export const batteryConfig = (deye: Deye, deviceSn: string): Promise<BatteryConfig> =>
  deye.call("/config/battery", { deviceSn }, BatteryAnswer);
