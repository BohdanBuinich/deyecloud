/* Every station endpoint the app calls. What they carry is shared/contract. */
import * as v from "valibot";
import {
  applyPatch, DayPatch,
  type BatteryHealth, type Day, type DeviceHistory, type DeviceSnapshot, type GridEvents, type LoginResult,
  type MonthHistory, type PollResult, type Settings, type YearHistory,
} from "../../shared/contract";
import { get, post, SIGNED_OUT } from "./http";

/* ── Session ── */

export const postLogin = (pin: string) => post<LoginResult>("/api/login", { pin });

export async function postLogout(): Promise<void> {
  await post("/api/logout");
  window.dispatchEvent(new Event(SIGNED_OUT));
}

/* ── Building (public; today arrives over the station link) ── */

/** A stored day, whole. */
export async function getDay(date: string): Promise<Day> {
  const day = applyPatch(null, v.parse(DayPatch, await get<unknown>(`/api/history?range=day&date=${date}`)));
  if (day === "resync") throw new Error("partial day");
  return day;
}

export const getMonth = (date: string) => get<MonthHistory>(`/api/history?range=month&date=${date}`);
export const getYear = (date: string) => get<YearHistory>(`/api/history?range=year&date=${date}`);

/* ── Operator ── */

export const getDevice = () => get<DeviceSnapshot | null>("/api/device");
export const getDeviceHistory = (sn: string, days: number, keys: string[]) =>
  get<DeviceHistory>(`/api/device/history?${new URLSearchParams({ sn, days: String(days), keys: keys.join(",") })}`);
export const getBatteryHealth = () => get<BatteryHealth | null>("/api/battery/health");
export const getEvents = (days: number) => get<GridEvents>(`/api/events?days=${days}`);
export const getSettings = () => get<Settings>("/api/settings");
export const saveSettings = (settings: Settings) => post<Settings>("/api/settings", settings);
export const postPoll = () => post<PollResult>("/api/_poll");
