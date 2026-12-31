/* The station: its live figures, its devices and its alarm log. */
import * as v from "valibot";
import type { DeyeAlert } from "../../shared/contract";
import { DAY_S } from "../../shared/durations";
import type { Deye } from "./client";
import { list, Name, Num, Seconds, Text } from "./values";

/* ── Live figures ── */

const LatestAnswer = v.pipe(
  v.object({
    lastUpdateTime: v.nullish(Seconds, null),
    generationPower: Num,
    consumptionPower: Num,
    wirePower: Num,
    batteryPower: Num,
    batterySOC: Num,
  }),
  v.transform((x) => ({
    at: x.lastUpdateTime,
    genPower: x.generationPower,
    usePower: x.consumptionPower,
    gridPower: x.wirePower,
    battPower: x.batteryPower,
    soc: x.batterySOC,
  })),
);
/** Watts and %, in Deye's signs: + import, + discharge. */
export type StationLatest = v.InferOutput<typeof LatestAnswer>;

export const stationLatest = (deye: Deye): Promise<StationLatest> =>
  deye.call("/station/latest", { stationId: deye.stationId }, LatestAnswer);

/* ── Paged lists ── */

/** The most items Deye gives at once. */
const PAGE_SIZE = 200;
const MAX_PAGES = 10;

async function allPages<T>(
  page: (range: { page: number; size: number }) => Promise<{ items: T[]; total: number | null }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let n = 1; n <= MAX_PAGES; n++) {
    const { items, total } = await page({ page: n, size: PAGE_SIZE });
    all.push(...items);
    if (n * PAGE_SIZE >= (total ?? 0)) return all;
  }
  throw new Error(`Deye listed more than ${MAX_PAGES * PAGE_SIZE} items`);
}

/* ── Devices ── */

/** `connectStatus` 0; 1 is online, 2 in alarm (and connected). */
const DISCONNECTED = 0;

const DevicesAnswer = v.object({
  total: Num,
  deviceListItems: list(
    v.pipe(
      v.object({ deviceSn: Name, deviceType: Text, connectStatus: Num }),
      v.transform((x) => ({
        sn: x.deviceSn,
        type: x.deviceType,
        connected: x.connectStatus == null ? null : x.connectStatus !== DISCONNECTED,
      })),
    ),
  ),
});
export type DeviceIdentity = v.InferOutput<typeof DevicesAnswer>["deviceListItems"][number];

export const stationDevices = (deye: Deye): Promise<DeviceIdentity[]> =>
  allPages(async (range) => {
    const { deviceListItems: items, total } = await deye.call(
      "/station/device",
      { stationIds: [deye.stationId], ...range },
      DevicesAnswer,
    );
    return { items, total };
  });

/* ── Alarms ── */

const AlarmsAnswer = v.object({
  total: Num,
  stationAlertItems: list(
    v.pipe(
      v.object({
        alertId: Name,
        alertStartTime: Seconds,
        alertEndTime: v.nullish(v.fallback(v.nullable(Seconds), null), null),
        deviceSn: Text,
        alertName: Text,
        level: Num,
        impact: Num,
        status: Num,
      }),
      v.transform((x): DeyeAlert => ({
        alertId: x.alertId,
        deviceSn: x.deviceSn,
        name: x.alertName.replace(/\u00a0/g, " ").trim(),
        level: x.level ?? 0,
        impact: x.impact ?? 0,
        start: x.alertStartTime,
        end: x.alertEndTime,
        status: x.status ?? 0,
      })),
    ),
  ),
});

/** Deye's longest range for the alarm log. */
export const ALARM_RANGE_S = 180 * DAY_S;

/** Alarms that started in [from, to], ended or not. */
export const stationAlarms = (deye: Deye, from: number, to: number): Promise<DeyeAlert[]> =>
  allPages(async (range) => {
    const { stationAlertItems: items, total } = await deye.call(
      "/station/alertList",
      { stationId: deye.stationId, startTimestamp: from, endTimestamp: to, ...range },
      AlarmsAnswer,
    );
    return { items, total };
  });
