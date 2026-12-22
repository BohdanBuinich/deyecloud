/* What Deye knows about the station now: its totals, its devices, their measure points,
   alarms and battery settings. */
import type { DeviceData, DeyeAlert } from "../../shared/contract";
import type { Deye } from "./client";
import { object, text } from "./envelope";
import { number, seconds } from "./values";

const PAGE_SIZE = 100;

/** The objects of a list the answer must have. */
function list(answer: Record<string, unknown>, field: string, path: string): Record<string, unknown>[] {
  const items = answer[field];
  if (!Array.isArray(items)) throw new Error(`Deye ${path} omitted ${field}`);
  return items.map(object);
}

async function* pages(deye: Deye, path: string, payload: object, field: string, maxPages: number) {
  for (let page = 1; page <= maxPages; page++) {
    const answer = await deye.call(path, { ...payload, page, size: PAGE_SIZE });
    const items = list(answer, field, path);
    yield* items;
    if (items.length < PAGE_SIZE || (typeof answer.total === "number" && page * PAGE_SIZE >= answer.total)) return;
  }
  throw new Error(`Deye ${path} pagination limit exceeded`);
}

export interface StationLatest {
  at: number | null;
  genPower: number | null;
  usePower: number | null;
  gridPower: number | null;
  battPower: number | null;
  soc: number | null;
}

export async function stationLatest(deye: Deye): Promise<StationLatest> {
  const answer = await deye.call("/station/latest", { stationId: deye.stationId });
  // Deye does not document one shape for this answer, so every one it may use is read.
  const x = object((Array.isArray(answer.stationDataItems) ? answer.stationDataItems[0] : null) ?? answer.data ?? answer);
  return { at: seconds(x.lastUpdateTime), genPower: number(x.generationPower ?? x.pvPower), usePower: number(x.consumptionPower ?? x.loadPower),
    gridPower: number(x.wirePower ?? x.gridPower ?? x.purchasePower), battPower: number(x.batteryPower),
    soc: number(x.batterySOC ?? x.batterySoc ?? x.soc) };
}

export interface DeviceIdentity { sn: string; type: string; connected: boolean | null }

export async function deviceInventory(deye: Deye): Promise<DeviceIdentity[]> {
  const devices: DeviceIdentity[] = [];
  for await (const row of pages(deye, "/station/device", { stationIds: [deye.stationId] }, "deviceListItems", 10)) {
    const sn = text(row.deviceSn ?? row.sn).trim(), status = number(row.connectStatus);
    if (sn) devices.push({ sn, type: text(row.deviceType), connected: status === 1 ? true : status === 0 ? false : null });
  }
  return devices;
}

/** The measure points of one inverter at one time. */
export interface DeviceReport { sn: string; at: number | null; state: number | null; points: DeviceData[] }

/** Deye answers for at most ten devices at a time. */
const DEVICES_PER_CALL = 10;

const points = (items: unknown[]): DeviceData[] => items.map(object).flatMap(({ key, value, unit }) =>
  typeof key === "string" && (typeof value === "string" || typeof value === "number") ? [{ key, value: String(value), unit: text(unit) }] : []);

export async function deviceLatest(deye: Deye, serials: string[]): Promise<DeviceReport[]> {
  const path = "/device/latest";
  const reports: DeviceReport[] = [];
  for (let i = 0; i < serials.length; i += DEVICES_PER_CALL) {
    const asked = serials.slice(i, i + DEVICES_PER_CALL);
    for (const row of list(await deye.call(path, { deviceList: asked }), "deviceDataList", path)) {
      const sn = text(row.deviceSn ?? row.sn);
      if (!asked.includes(sn) || !Array.isArray(row.dataList)) continue;
      reports.push({ sn, at: seconds(row.collectionTime), state: number(row.deviceState), points: points(row.dataList) });
    }
  }
  return reports;
}

/** Alarms that started in [from, to], ended or not. */
export async function stationAlerts(deye: Deye, from: number, to: number): Promise<DeyeAlert[]> {
  const alarms: DeyeAlert[] = [];
  const range = { stationId: deye.stationId, startTimestamp: from, endTimestamp: to };
  for await (const row of pages(deye, "/station/alertList", range, "stationAlertItems", 20)) {
    const alertId = text(row.alertId), start = seconds(row.alertStartTime);
    if (start == null || !alertId) continue;
    alarms.push({ alertId, deviceSn: text(row.deviceSn), name: text(row.alertName).replace(/\u00a0/g, " ").trim(),
      level: number(row.level) ?? 0, impact: number(row.impact) ?? 0, start, end: seconds(row.alertEndTime), status: number(row.status) ?? 0 });
  }
  return alarms;
}

/** Charge levels (%) the inverter is set to: where it shuts down, where it warns. */
export interface BatteryConfig { shutdown: number | null; low: number | null }

const percent = (value: unknown) => {
  const n = number(value);
  return n != null && n >= 0 && n <= 100 ? n : null;
};

export async function batteryConfig(deye: Deye, deviceSn: string): Promise<BatteryConfig> {
  const x = await deye.call("/config/battery", { deviceSn });
  return { shutdown: percent(x.battShutDownCapacity), low: percent(x.battLowCapacity) };
}
