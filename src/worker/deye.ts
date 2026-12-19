import type { DeyeAlert, DeviceData } from "../shared/deviceTypes";
import { addDays, calendarDayMs } from "../shared/siteTime";
import { buildingStationId } from "./buildingAccess";
import { apiPost } from "./deyeHttp";
import type { Env } from "./env";

type RecordData = Record<string, unknown>;
const PAGE_SIZE = 100;

function object(value: unknown): RecordData {
  return value != null && typeof value === "object" && !Array.isArray(value) ? value as RecordData : {};
}

export function pointValue(value: unknown): number | undefined {
  if (typeof value === "string" && !value.trim()) return undefined;
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export function toSec(raw: unknown): number | null {
  const value = pointValue(raw);
  if (value != null) return value > 0 ? Math.floor(value > 1e12 ? value / 1000 : value) : null;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)) return null;
  if (calendarDayMs(raw.slice(0, 10)) == null) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : null;
}

export function getStationId(env: Env): string {
  const id = buildingStationId(env);
  if (!id) throw new Error("DEYE_STATION_ID must be a positive integer");
  return id;
}

export function dayRange(day: string): [string, string] {
  const next = addDays(day, 1);
  // A range within the same month also works for the last day.
  return next.slice(0, 7) === day.slice(0, 7) ? [day, next] : [addDays(day, -1), day];
}

function requireSuccess(raw: unknown, path: string): RecordData {
  const data = object(raw);
  if (data.success !== true || (typeof data.status === "number" && data.status >= 400)) {
    const code = typeof data.code === "number" || typeof data.code === "string" ? ` (${String(data.code).slice(0, 24)})` : "";
    throw new Error(`Deye ${path} did not return success${code}`);
  }
  return data;
}

async function* pages(env: Env, path: string, payload: RecordData, field: string, maxPages: number) {
  for (let page = 1; page <= maxPages; page++) {
    const result = requireSuccess(await apiPost(env, path, { ...payload, page, size: PAGE_SIZE }), path);
    const items = result[field];
    if (!Array.isArray(items)) throw new Error(`Deye ${path} omitted ${field}`);
    yield* items.map(object);
    if (items.length < PAGE_SIZE || (typeof result.total === "number" && page * PAGE_SIZE >= result.total)) return;
  }
  throw new Error(`Deye ${path} pagination limit exceeded`);
}

export async function stationLatest(env: Env) {
  const path = "/station/latest";
  const result = requireSuccess(await apiPost(env, path, { stationId: Number(getStationId(env)) }), path);
  const d = object((Array.isArray(result.stationDataItems) ? result.stationDataItems[0] : null) ?? result.data ?? result);
  return { at: toSec(d.lastUpdateTime), genPower: pointValue(d.generationPower ?? d.pvPower),
    usePower: pointValue(d.consumptionPower ?? d.loadPower), gridPower: pointValue(d.wirePower ?? d.gridPower ?? d.purchasePower),
    battPower: pointValue(d.batteryPower), soc: pointValue(d.batterySOC ?? d.batterySoc ?? d.soc) };
}

export function getHistory(env: Env, granularity: 1 | 2, startAt: string, endAt: string, stationId = getStationId(env)) {
  return apiPost(env, "/station/history", { stationId: Number(stationId), granularity, startAt, endAt });
}

export function dayItem(raw: unknown, day: string, requireDate = false): RecordData | null {
  const items = object(raw).stationDataItems;
  if (!Array.isArray(items) || !items.length) return null;
  if (!requireDate && !items.some((value) => object(value).year != null)) return object(items[0]);
  const p2 = (n: unknown) => String(n).padStart(2, "0");
  return items.map(object).find((d) => `${d.year}-${p2(d.month)}-${p2(d.day)}` === day) ?? null;
}

export function dayEnergy(raw: unknown, day: string) {
  const data = object(raw);
  if (data.success !== true || (typeof data.status === "number" && data.status >= 400)) return null;
  const row = dayItem(data, day, true);
  if (!row) return null;
  const totals = {
    gen: pointValue(row.generationValue) ?? null, use: pointValue(row.consumptionValue) ?? null,
    buy: pointValue(row.purchaseValue) ?? null, sell: pointValue(row.gridValue) ?? null,
    charge: pointValue(row.chargeValue) ?? null, discharge: pointValue(row.dischargeValue) ?? null,
  };
  return Object.values(totals).some((value) => value != null) ? totals : null;
}

export async function stationDayEnergy(env: Env, day: string) {
  return dayEnergy(await getHistory(env, 2, ...dayRange(day)), day);
}

export interface DeviceIdentity { sn: string; type: string; connected: boolean | null }

export async function listDevices(env: Env): Promise<DeviceIdentity[]> {
  const devices: DeviceIdentity[] = [];
  for await (const row of pages(env, "/station/device", { stationIds: [Number(getStationId(env))] }, "deviceListItems", 10)) {
    const serial = row.deviceSn ?? row.sn;
    if (typeof serial !== "string" || !serial.trim()) continue;
    const status = pointValue(row.connectStatus);
    devices.push({ sn: serial.trim(), type: String(row.deviceType ?? ""), connected: status === 1 ? true : status === 0 ? false : null });
  }
  return devices;
}

export interface DeviceReport { sn: string; at: number | null; state: number | null; points: DeviceData[] }

export async function deviceLatest(env: Env, serials: string[]): Promise<{ success: true; deviceDataList: DeviceReport[] }> {
  const path = "/device/latest";
  const reports: DeviceReport[] = [];
  for (let i = 0; i < serials.length; i += 10) {
    const batch = serials.slice(i, i + 10);
    const rows = requireSuccess(await apiPost(env, path, { deviceList: batch }), path).deviceDataList;
    if (!Array.isArray(rows)) throw new Error(`Deye ${path} omitted deviceDataList`);
    for (const item of rows) {
      const d = object(item);
      const sn = String(d.deviceSn ?? d.sn ?? "");
      if (!batch.includes(sn) || !Array.isArray(d.dataList)) continue;
      const points = d.dataList.map(object).flatMap((p) => {
        if (typeof p.key !== "string" || (typeof p.value !== "string" && typeof p.value !== "number")) return [];
        return [{ key: p.key, value: String(p.value), unit: typeof p.unit === "string" ? p.unit : "" }];
      });
      reports.push({ sn, at: toSec(d.collectionTime), state: pointValue(d.deviceState) ?? null, points });
    }
  }
  return { success: true, deviceDataList: reports };
}

export async function stationAlerts(env: Env, startTimestamp: number, endTimestamp: number): Promise<DeyeAlert[]> {
  const alarms: DeyeAlert[] = [];
  const payload = { stationId: Number(getStationId(env)), startTimestamp, endTimestamp };
  for await (const row of pages(env, "/station/alertList", payload, "stationAlertItems", 20)) {
    const start = toSec(row.alertStartTime);
    if (start == null || row.alertId == null) continue;
    alarms.push({ alertId: String(row.alertId), deviceSn: String(row.deviceSn ?? ""),
      name: String(row.alertName ?? "").replace(/\u00a0/g, " ").trim(),
      level: pointValue(row.level) ?? 0, impact: pointValue(row.impact) ?? 0,
      start, end: toSec(row.alertEndTime), status: pointValue(row.status) ?? 0 });
  }
  return alarms;
}

export async function deviceBatteryConfig(env: Env, sn: string) {
  const path = "/config/battery";
  const d = requireSuccess(await apiPost(env, path, { deviceSn: sn }), path);
  const pct = (v: unknown) => {
    const n = pointValue(v);
    return n != null && n >= 0 && n <= 100 ? n : null;
  };
  return { shutdown: pct(d.battShutDownCapacity), low: pct(d.battLowCapacity) };
}
