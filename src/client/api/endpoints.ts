/* Every station endpoint the app calls, with the shape it answers. */
import type { BuildingReading } from "../../shared/buildingStatus";
import type { DeviceSnapshot } from "../../shared/deviceTypes";
import type { LoginError } from "../../shared/auth";
import type { PowerEvent, Sample, Span } from "../../shared/power";
import { SIGNED_OUT, get, post } from "./http";

/* ── Session ── */
export interface Session { role: "operator" | "public" }
export type LoginResult = { ok: true; session: Session } | { ok: false; error?: LoginError; retryAfter?: number };

export const getSession = () => get<Session>("/api/session");
export const postLogin = (pin: string) => post<LoginResult>("/api/login", { pin });
export async function postLogout(): Promise<void> {
  const r = await post<{ ok: boolean } | null>("/api/logout");
  if (!r?.ok) throw new Error("logout failed");
  window.dispatchEvent(new Event(SIGNED_OUT));
}

/* ── Building (public, live over /api/live) ── */
export interface BuildingPower {
  at: number;
  on: boolean | null;         // mains present in the newest known span
  since: number | null;       // when that state began
  sinceSoc: number | null;    // charge at that moment
  avgBattW: number | null;    // battery power over the last 15 min (+ discharge)
  fault: boolean;
  alerts: number;
}
export interface Status {
  serverTime: number;
  reading: BuildingReading | null;
  power: BuildingPower | null;
  battery: { capKwh: number | null; floorSoc: number | null };
  lowSoc: number;
  station: { name: string | null; address: string | null };
}
export interface DayTotals { use: number | null; buy: number | null; charge: number | null; discharge: number | null }
/** A station day: its samples, its known grid spans (on/off mains) and its energy totals. */
export interface Day { date: string; points: Sample[]; grid: (Span & { on: boolean })[]; totals: DayTotals | null }

/** What the station pushes over the socket. */
export type LiveMessage =
  | { type: "snapshot"; build: string; status: Status; day: Day }
  | { type: "day"; status: Status; day: Day }
  | { type: "tick"; status: Status; date: string; points: Sample[]; grid: Day["grid"]; totals: DayTotals | null };

/** The same status and day over plain HTTP, when the socket cannot deliver them. */
export const getStatus = () => get<{ status: Status; day: Day }>("/api/status");

export const liveUrl = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`;

export interface MonthRow { day: string; use: number | null; buy: number | null; charge: number | null; discharge: number | null; outage_min: number | null; known_min: number | null }
export interface YearRow { month: string; use: number | null; buy: number | null; charge: number | null; discharge: number | null; days: number; outage_min: number | null; known_min: number | null }

export const getDay = (date: string) => get<Day>(`/api/history?range=day&date=${date}`);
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
export const getBatteryHealth = () => get<BatteryHealth | null>("/api/battery/health");

export const getEvents = (days = 7) => get<{ days: number; events: PowerEvent[] }>(`/api/events?days=${days}`);

export interface Settings { capKwh: number | null; lowSoc: number; rate: number | null }
export const getSettings = () => get<Settings>("/api/settings");
export const saveSettings = (s: Settings) => post<{ ok: true; settings: Settings }>("/api/settings", s);

export type PollResult = { ok: true; observedAt: number | null } | { ok: false; retryAfter: number };
export const postPoll = () => post<PollResult>("/api/_poll");
