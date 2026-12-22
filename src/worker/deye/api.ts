/* The Deye calls the station makes, and how their answers are read. Deye answers
   HTTP 200 for many failures, so every envelope is checked for `success`. */
import type { DeviceData, DeyeAlert } from "../../shared/contract/device";
import { addDays, calendarDayMs, monthBounds } from "../../shared/siteTime";
import type { Deye } from "./client";

/** A string or number field of Deye JSON as text; anything else is "". */
const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

type Obj = Record<string, unknown>;
const PAGE_SIZE = 100;

const object = (v: unknown): Obj => v != null && typeof v === "object" && !Array.isArray(v) ? v as Obj : {};

export function pointValue(value: unknown): number | undefined {
  if (typeof value === "string" && !value.trim()) return undefined;
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** Unix seconds from seconds, milliseconds or an ISO time with an explicit offset. */
export function toSec(raw: unknown): number | null {
  const value = pointValue(raw);
  if (value != null) return value > 0 ? Math.floor(value > 1e12 ? value / 1000 : value) : null;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)) return null;
  if (calendarDayMs(raw.slice(0, 10)) == null) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : null;
}

/** Why an envelope failed, or null. */
export function deyeFailed(res: any): string | null {
  if (!res) return "no response";
  if (res.success === false) return `${res.code ?? ""} ${res.msg ?? ""}`.trim() || "success:false";
  if (typeof res.status === "number" && res.status >= 400) return `http ${res.status}`;
  return null;
}

function requireSuccess(raw: unknown, path: string): Obj {
  const why = deyeFailed(raw);
  if (why || object(raw).success !== true) throw new Error(`Deye ${path} did not return success (${(why ?? "no flag").slice(0, 40)})`);
  return object(raw);
}

async function* pages(d: Deye, path: string, payload: Obj, field: string, maxPages: number) {
  for (let page = 1; page <= maxPages; page++) {
    const result = requireSuccess(await d.post(path, { ...payload, page, size: PAGE_SIZE }), path);
    const items = result[field];
    if (!Array.isArray(items)) throw new Error(`Deye ${path} omitted ${field}`);
    yield* items.map(object);
    if (items.length < PAGE_SIZE || (typeof result.total === "number" && page * PAGE_SIZE >= result.total)) return;
  }
  throw new Error(`Deye ${path} pagination limit exceeded`);
}

/* ── Live readings ── */

export interface StationLatest { at: number | null; genPower?: number; usePower?: number; gridPower?: number; battPower?: number; soc?: number }

export async function stationLatest(d: Deye): Promise<StationLatest> {
  const path = "/station/latest";
  const result = requireSuccess(await d.post(path, { stationId: d.cfg.stationId }), path);
  const x = object((Array.isArray(result.stationDataItems) ? result.stationDataItems[0] : null) ?? result.data ?? result);
  return { at: toSec(x.lastUpdateTime), genPower: pointValue(x.generationPower ?? x.pvPower),
    usePower: pointValue(x.consumptionPower ?? x.loadPower), gridPower: pointValue(x.wirePower ?? x.gridPower ?? x.purchasePower),
    battPower: pointValue(x.batteryPower), soc: pointValue(x.batterySOC ?? x.batterySoc ?? x.soc) };
}

export interface DeviceIdentity { sn: string; type: string; connected: boolean | null }

export async function deviceInventory(d: Deye): Promise<DeviceIdentity[]> {
  const devices: DeviceIdentity[] = [];
  for await (const row of pages(d, "/station/device", { stationIds: [d.cfg.stationId] }, "deviceListItems", 10)) {
    const sn = row.deviceSn ?? row.sn;
    if (typeof sn !== "string" || !sn.trim()) continue;
    const status = pointValue(row.connectStatus);
    devices.push({ sn: sn.trim(), type: text(row.deviceType), connected: status === 1 ? true : status === 0 ? false : null });
  }
  return devices;
}

export interface DeviceReport { sn: string; at: number | null; state: number | null; points: DeviceData[] }

export async function deviceLatest(d: Deye, serials: string[]): Promise<DeviceReport[]> {
  const path = "/device/latest";
  const reports: DeviceReport[] = [];
  for (let i = 0; i < serials.length; i += 10) {
    const batch = serials.slice(i, i + 10);
    const rows = requireSuccess(await d.post(path, { deviceList: batch }), path).deviceDataList;
    if (!Array.isArray(rows)) throw new Error(`Deye ${path} omitted deviceDataList`);
    for (const item of rows.map(object)) {
      const sn = text(item.deviceSn ?? item.sn);
      if (!batch.includes(sn) || !Array.isArray(item.dataList)) continue;
      const points = item.dataList.map(object).flatMap((p) =>
        typeof p.key === "string" && (typeof p.value === "string" || typeof p.value === "number")
          ? [{ key: p.key, value: String(p.value), unit: typeof p.unit === "string" ? p.unit : "" }] : []);
      reports.push({ sn, at: toSec(item.collectionTime), state: pointValue(item.deviceState) ?? null, points });
    }
  }
  return reports;
}

export async function stationAlerts(d: Deye, from: number, to: number): Promise<DeyeAlert[]> {
  const alarms: DeyeAlert[] = [];
  for await (const row of pages(d, "/station/alertList", { stationId: d.cfg.stationId, startTimestamp: from, endTimestamp: to }, "stationAlertItems", 20)) {
    const start = toSec(row.alertStartTime);
    if (start == null || row.alertId == null) continue;
    alarms.push({ alertId: text(row.alertId), deviceSn: text(row.deviceSn),
      name: text(row.alertName).replace(/\u00a0/g, " ").trim(), level: pointValue(row.level) ?? 0,
      impact: pointValue(row.impact) ?? 0, start, end: toSec(row.alertEndTime), status: pointValue(row.status) ?? 0 });
  }
  return alarms;
}

/** Charge levels (%) the inverter is set to: where it shuts down, where it warns. */
export interface BatteryConfig { shutdown: number | null; low: number | null }

export async function batteryConfig(d: Deye, sn: string): Promise<BatteryConfig> {
  const path = "/config/battery";
  const x = requireSuccess(await d.post(path, { deviceSn: sn }), path);
  const pct = (v: unknown) => { const n = pointValue(v); return n != null && n >= 0 && n <= 100 ? n : null; };
  return { shutdown: pct(x.battShutDownCapacity), low: pct(x.battLowCapacity) };
}

/* ── History ── */

/** Deye's energy figures (kWh) by the name the station stores them under. */
const ENERGY = { gen: "generationValue", use: "consumptionValue", buy: "purchaseValue", sell: "gridValue", charge: "chargeValue", discharge: "dischargeValue" } as const;
type EnergyField = keyof typeof ENERGY;
export const ENERGY_FIELDS = Object.keys(ENERGY) as EnergyField[];

export type EnergyTotals = Record<EnergyField, number | null>;
export type DayEnergy = { day: string } & EnergyTotals;
/** A day of Deye's month list, with every figure. */
export type CertifiedDay = { day: string } & Record<EnergyField, number>;

const energyOf = <T>(read: (key: string) => T) =>
  Object.fromEntries(ENERGY_FIELDS.map((field) => [field, read(ENERGY[field])])) as Record<EnergyField, T>;

/** Deye wants a two-day range; the day and the next one, or the previous one on a month's last day. */
export function dayRange(day: string): [string, string] {
  const next = addDays(day, 1);
  return next.slice(0, 7) === day.slice(0, 7) ? [day, next] : [addDays(day, -1), day];
}

const p2 = (n: unknown) => String(n).padStart(2, "0");
const itemDay = (x: Obj) => `${String(x.year).padStart(4, "0")}-${p2(x.month)}-${p2(x.day)}`;

/** The day totals of `day` in a granularity-2 answer, or null when Deye has no item for it. */
export function dayEnergy(raw: unknown, day: string): EnergyTotals | null {
  if (deyeFailed(raw) || object(raw).success !== true) return null;
  const items = object(raw).stationDataItems;
  const row = Array.isArray(items) ? items.map(object).find((x) => itemDay(x) === day) : undefined;
  if (!row) return null;
  const totals = energyOf((key) => pointValue(row[key]) ?? null);
  return Object.values(totals).some((x) => x != null) ? totals : null;
}

export async function dayTotals(d: Deye, day: string): Promise<EnergyTotals | null> {
  const [startAt, endAt] = dayRange(day);
  return dayEnergy(await d.post("/station/history", { stationId: d.cfg.stationId, granularity: 2, startAt, endAt }), day);
}

export interface Frame { ts: number; gen: number | null; use: number | null; grid: number | null; batt: number | null; soc: number | null }

/** Intraday frames of `day`. Throws when Deye's envelope failed. */
export async function dayFrames(d: Deye, day: string): Promise<Frame[]> {
  const raw = await d.post("/station/history", { stationId: d.cfg.stationId, granularity: 1, startAt: day, endAt: day });
  const why = deyeFailed(raw);
  if (why) throw new Error(`frames: ${why}`);
  const items = object(raw).stationDataItems;
  return (Array.isArray(items) ? items.map(object) : []).flatMap((x) => {
    const ts = toSec(x.timeStamp);
    const n = (v: unknown) => pointValue(v) ?? null;
    return ts == null ? [] : [{ ts, gen: n(x.generationPower), use: n(x.consumptionPower), grid: n(x.wirePower ?? x.gridPower),
      batt: n(x.batteryPower), soc: n(x.batterySOC) }];
  });
}

/** Deye's month list read strictly: every item a real date of `ym`; an item missing a figure is
 *  left out; a duplicate or foreign date makes the whole answer unusable. */
export function parseMonth(res: any, ym: string): CertifiedDay[] {
  if (!res || res.success !== true || !Array.isArray(res.stationDataItems)) throw new Error("deye month answer not understood");
  const out: CertifiedDay[] = [], seen = new Set<string>();
  for (const x of res.stationDataItems.map(object)) {
    if (![x.year, x.month, x.day].every((v) => Number.isInteger(v) && (v as number) > 0)) throw new Error("deye item without a full date");
    const day = itemDay(x);
    if (calendarDayMs(day) == null || !day.startsWith(ym + "-")) throw new Error(`deye item ${day} is not a day of ${ym}`);
    if (seen.has(day)) throw new Error(`deye returned ${day} twice`);
    seen.add(day);
    const totals = energyOf((key) => x[key]);
    if (!Object.values(totals).every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) continue;
    out.push({ day, ...totals as Record<EnergyField, number> });
  }
  return out;
}

export async function monthTotals(d: Deye, ym: string): Promise<CertifiedDay[]> {
  const [start, end] = monthBounds(ym);
  const raw = await d.post("/station/history", { stationId: d.cfg.stationId, granularity: 2, startAt: start, endAt: addDays(end, -1) });
  const why = deyeFailed(raw);
  if (why) throw new Error(`deye: ${why}`);
  return parseMonth(raw, ym);
}
