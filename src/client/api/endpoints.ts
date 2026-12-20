/* Every station endpoint the app calls, with the shape it answers. */
import * as v from "valibot";
import { applyPatch, DayPatch, type Day } from "../../shared/contract";
import type { DeviceSnapshot } from "../../shared/deviceTypes";
import type { LoginError } from "../../shared/auth";
import type { PowerEvent } from "../../shared/power";
import { SIGNED_OUT, get, post } from "./http";

/* ── Session ── */
export interface Session { role: "operator" | "public" }
export type LoginResult = { ok: true; session: Session } | { ok: false; error?: LoginError; retryAfter?: number };

export const postLogin = (pin: string) => post<LoginResult>("/api/login", { pin });
export async function postLogout(): Promise<void> {
  const r = await post<{ ok: boolean } | null>("/api/logout");
  if (!r?.ok) throw new Error("logout failed");
  window.dispatchEvent(new Event(SIGNED_OUT));
}

/* ── Building (public; today arrives over the station link) ── */
export type { Day, DayTotals, Status } from "../../shared/contract";
import type { Health } from "../../shared/contract";

/** A stored day, whole. */
export async function getDay(date: string): Promise<Day> {
  const day = applyPatch(null, v.parse(DayPatch, await get<unknown>(`/api/history?range=day&date=${date}`)));
  if (day === "resync") throw new Error("partial day");
  return day;
}

export interface MonthRow { day: string; use: number | null; buy: number | null; charge: number | null; discharge: number | null; outage_min: number | null; known_min: number | null }
export interface YearRow { month: string; use: number | null; buy: number | null; charge: number | null; discharge: number | null; days: number; outage_min: number | null; known_min: number | null }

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

export interface Settings { capKwh: number | null; lowSoc: number; cutoffSoc: number | null; rate: number | null }
export const getSettings = () => get<Settings>("/api/settings");
export const saveSettings = (s: Settings) => post<{ ok: true; settings: Settings }>("/api/settings", s);

export type PollResult = { ok: true; observedAt: number | null } | { ok: false; retryAfter: number };
export const postPoll = () => post<PollResult>("/api/_poll");

export type { Health } from "../../shared/contract";
export const getHealth = () => get<Health>("/api/_health");
