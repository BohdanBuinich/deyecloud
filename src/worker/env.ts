import { SITE_TIME_ZONE } from "../shared/format";
import { dayAt, selectSiteTimeZone, type SiteTimeZone } from "../shared/siteTime";

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  DEYE_BASE_URL: string;
  DEYE_RELAY_URL?: string;
  DEYE_APP_ID: string;
  DEYE_APP_SECRET: string;
  DEYE_EMAIL: string;
  DEYE_PASSWORD: string;
  DEYE_COMPANY_ID?: string;
  DEYE_STATION_ID?: string;
  SITE_TIME_ZONE?: SiteTimeZone;
  APP_PIN?: string;
  BUILDING_NAME?: string;
  BUILDING_ADDRESS?: string;
  SESSION_SECRET?: string;
  GRID_NOMINAL_V?: string;
  GRID_NOMINAL_HZ?: string;
  TELEGRAM_BUILDING_BOT_TOKEN?: string;
  TELEGRAM_BUILDING_GROUP_ID?: string;
  TELEGRAM_BUILDING_WEBHOOK_SECRET?: string;
  TELEGRAM_BUILDING_STATISTICS_URL?: string;
  TELEGRAM_ALERT_USER_IDS?: string;
}

export const stationZone = (env: Env) => selectSiteTimeZone(env.SITE_TIME_ZONE || SITE_TIME_ZONE);
export const stationDay = (env: Env, ts = Date.now() / 1000) => dayAt(ts, stationZone(env));

export type ApiEnv = { Bindings: Env; Variables: { stationId: string } };
export const SAMPLES_RETENTION_DAYS = 90;
export const DEVICE_RETENTION_DAYS = 180;
export const STALE_AFTER_S = 12 * 60;
