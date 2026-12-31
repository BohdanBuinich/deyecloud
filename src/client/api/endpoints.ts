/* Every station endpoint the app calls. What they carry is shared/contract. */
import * as v from "valibot";
import { API } from "../../shared/api";
import {
  applyPatch,
  DayPatch,
  type BatteryHealth,
  type Day,
  type DeviceHistory,
  type DeviceSnapshot,
  type GridEvents,
  type LoginResult,
  type MonthHistory,
  type Settings,
  type YearHistory,
} from "../../shared/contract";
import { get, post } from "./http";

/* ── Session ── */

export const postLogin = (pin: string) => post<LoginResult>(API.login, { pin });

/* ── Building (public; today arrives over the station link) ── */

/** A stored day, whole. */
export async function getDay(date: string): Promise<Day> {
  const day = applyPatch(null, v.parse(DayPatch, await get<unknown>(`${API.history}?range=day&date=${date}`)));
  if (day === "resync") throw new Error("partial day");
  return day;
}

export const getMonth = (date: string) => get<MonthHistory>(`${API.history}?range=month&date=${date}`);
export const getYear = (date: string) => get<YearHistory>(`${API.history}?range=year&date=${date}`);

/* ── Operator ── */

export const getDevice = () => get<DeviceSnapshot | null>(API.device);
export const getDeviceHistory = (sn: string, days: number, keys: string[]) =>
  get<DeviceHistory>(`${API.deviceHistory}?${new URLSearchParams({ sn, days: String(days), keys: keys.join(",") })}`);
export const getBatteryHealth = () => get<BatteryHealth | null>(API.batteryHealth);
export const getEvents = (days: number) => get<GridEvents>(`${API.events}?days=${days}`);
export const getSettings = () => get<Settings>(API.settings);
export const saveSettings = (settings: Settings) => post<Settings>(API.settings, settings);
