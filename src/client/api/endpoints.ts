/* Every Worker endpoint the app calls, with the shape it answers. */
import type { BuildingReading } from "../../shared/buildingStatus";
import type { DeviceSnapshot } from "../../shared/deviceTypes";
import type { LoginError } from "../../shared/auth";
import type { PowerEvent, Sample } from "../../shared/power";
import { SIGNED_OUT, get, post } from "./http";

/* ── Session ── */
export interface Session { authed: boolean; role: "operator" | "public" | null; building: boolean }
export type LoginResult = { ok: true; session: Session } | { ok: false; error?: LoginError; retryAfter?: number };

export const getSession = () => get<Session>("/api/session");
export const postLogin = (pin: string) => post<LoginResult>("/api/login", { pin });
export async function postLogout(): Promise<void> {
  const r = await post<{ ok: boolean } | null>("/api/logout");
  if (!r?.ok) throw new Error("logout failed");
  window.dispatchEvent(new Event(SIGNED_OUT));
}

/* ── Building (public) ── */
export interface BuildingPower {
  at: number;
  on: boolean | null;         // mains present, by the cron's reading of the samples
  since: number | null;       // when that state began
  sinceSoc: number | null;    // charge at that moment
  avgBattW: number | null;    // battery power over the last 15 min (+ discharge)
  fault: boolean;
  alerts: number;
}
export interface DayTotals { use: number | null; buy: number | null; charge: number | null; discharge: number | null }
export interface DayHistory { date: string; points: Sample[]; totals: DayTotals | null }
/** Part of a day: the samples from `after` on, or all of them when `full`. */
export interface DayDelta extends DayHistory { rev: string; full: boolean }

export interface BuildingStatus {
  reading: BuildingReading | null;
  power: BuildingPower | null;
  battery: { capKwh: number | null; floorSoc: number | null };
  lowSoc: number;
  station: { name: string | null; address: string | null };
  day?: DayDelta;
}
export const getStatus = (day?: { date: string; after?: number; rev?: string }) => {
  const query = day && new URLSearchParams({ day: day.date, ...(day.after != null && { after: String(day.after), rev: day.rev ?? "0" }) });
  return get<BuildingStatus>(`/api/building/status${query ? `?${query}` : ""}`);
};
export interface MonthRow { day: string; use: number | null; buy: number | null; charge: number | null; discharge: number | null; outage_min: number | null; known_min: number | null }
export interface YearRow { month: string; use: number | null; buy: number | null; discharge: number | null; days: number; outage_min: number | null; known_min: number | null }

export const getDay = (date: string) => get<DayHistory>(`/api/history?range=day&date=${date}`);
export const getMonth = (date: string) => get<{ date: string; points: MonthRow[] }>(`/api/history?range=month&date=${date}`);
export const getYear = (date: string) => get<{ date: string; points: YearRow[] }>(`/api/history?range=year&date=${date}`);

/* ── Operator ── */
export type Device = DeviceSnapshot;
export const getDevice = () => get<Device | null>("/api/device");

export interface TrendSeries { unit: string | null; points: { t: number; avg: number; min: number; max: number }[] }
export interface DeviceHistory { sn: string; days: number; bucketSeconds: number; from: number; to: number; series: Record<string, TrendSeries> }
export const getDeviceHistory = (sn: string, days: number, keys: string[]) =>
  get<DeviceHistory>(`/api/device/history?sn=${encodeURIComponent(sn)}&days=${days}&keys=${encodeURIComponent(keys.join(","))}`);

export interface BatteryHealth {
  days: number;
  ratedKwh: number | null;
  capKwh: number | null;
  soh: number | null;
  cycles: number | null;
  dod: { avg: number | null; minSoc: number | null; lowDays: number };
}
export const getBatteryHealth = () => get<BatteryHealth | null>("/api/battery/health?days=60");

export const getEvents = (days = 7) => get<{ days: number; events: PowerEvent[] }>(`/api/building/events?days=${days}`);

export interface Settings { capKwh: number | null; lowSoc: number; rate: number | null }
export const getSettings = () => get<Settings>("/api/settings");
export const saveSettings = (s: Settings) => post<{ ok: true; settings: Settings }>("/api/settings", s);

export interface PollResult { ok: boolean; observedAt: number | null; retryAfter: number }
export const postPoll = () => post<PollResult>("/api/_poll");
