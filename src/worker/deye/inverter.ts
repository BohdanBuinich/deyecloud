/* The inverter: its measure points now and in the past, and its battery settings. */
import * as v from "valibot";
import type { DeviceData } from "../../shared/contract";
import type { Deye } from "./client";
import { list, Name, Num, Seconds, Text } from "./values";

/* ── Measure points ── */

export const MeasurePoint = v.pipe(
  v.object({ key: Name, value: v.union([v.string(), v.number()]), unit: Text }),
  v.transform((x): DeviceData => ({ ...x, value: String(x.value) })),
);
const ReportsAnswer = v.object({
  deviceDataList: list(
    v.pipe(
      v.object({
        deviceSn: Name,
        collectionTime: v.nullish(Seconds, null),
        deviceState: Num,
        dataList: list(MeasurePoint),
      }),
      v.transform((x) => ({ sn: x.deviceSn, at: x.collectionTime, state: x.deviceState, points: x.dataList })),
    ),
  ),
});
/** What Deye's `deviceState` says of an inverter. */
export const DEVICE_STATE = { online: 1, alarm: 2, offline: 3 } as const;
/** The measure points of one inverter at one time; `state` is a `DEVICE_STATE`. */
export type DeviceReport = v.InferOutput<typeof ReportsAnswer>["deviceDataList"][number];

/** Deye answers for at most ten devices at a time. */
const DEVICES_PER_CALL = 10;

export async function latestReports(deye: Deye, serials: string[]): Promise<DeviceReport[]> {
  const reports: DeviceReport[] = [];
  for (let i = 0; i < serials.length; i += DEVICES_PER_CALL) {
    const { deviceDataList } = await deye.call(
      "/device/latest",
      { deviceList: serials.slice(i, i + DEVICES_PER_CALL) },
      ReportsAnswer,
    );
    reports.push(...deviceDataList.filter(({ sn }) => serials.includes(sn)));
  }
  return reports;
}

/* ── Past measure points ── */

const HistoryAnswer = v.object({
  dataList: v.optional(
    v.nullable(
      list(
        v.pipe(
          v.object({ time: Seconds, itemList: list(MeasurePoint) }),
          v.transform((x) => ({ at: x.time, points: x.itemList })),
        ),
      ),
    ),
    null,
  ),
});
/** Some of an inverter's measure points at one time. */
export type PastReport = Pick<DeviceReport, "points"> & { at: number };

/** Deye takes five points at once (seven are "list too long") and at most five days. */
const POINTS_PER_CALL = 5;

/** The readings of [from, to], at most five days, oldest first: one every three minutes. */
export async function inverterHistory(
  deye: Deye,
  deviceSn: string,
  measurePoints: string[],
  from: number,
  to: number,
): Promise<PastReport[]> {
  const byTime = new Map<number, PastReport>();
  for (let i = 0; i < measurePoints.length; i += POINTS_PER_CALL) {
    const { dataList } = await deye.call(
      "/device/historyRaw",
      { deviceSn, startTimestamp: from, endTimestamp: to, measurePoints: measurePoints.slice(i, i + POINTS_PER_CALL) },
      HistoryAnswer,
    );
    for (const { at, points } of dataList ?? [])
      byTime.set(at, { at, points: [...(byTime.get(at)?.points ?? []), ...points] });
  }
  return [...byTime.values()].sort((a, b) => a.at - b.at);
}

/* ── Battery settings ── */

const Percent = v.optional(v.fallback(v.nullable(v.pipe(v.number(), v.minValue(0), v.maxValue(100))), null), null);
const BatteryAnswer = v.pipe(
  v.object({ battShutDownCapacity: Percent }),
  v.transform((x) => x.battShutDownCapacity),
);

/** The charge (%) the inverter is set to shut down at. */
export const shutdownCharge = (deye: Deye, deviceSn: string): Promise<number | null> =>
  deye.call("/config/battery", { deviceSn }, BatteryAnswer);
