/* The variables and secrets the station reads, and what they mean. */
import { isPin, isSessionSecret, isStationId } from "../../shared/requirements";
import { selectSiteTimeZone } from "../../shared/siteTime";
import { relayKey } from "../crypto";
import type { DeyeConfig } from "../deye/client";

export interface StationEnv {
  DEYE_BASE_URL: string;
  DEYE_RELAY_URL?: string;
  DEYE_APP_ID: string;
  DEYE_APP_SECRET: string;
  DEYE_EMAIL: string;
  DEYE_PASSWORD: string;
  DEYE_COMPANY_ID?: string;
  DEYE_STATION_ID?: string;
  SITE_TIME_ZONE?: string;
  APP_PIN?: string;
  SESSION_SECRET?: string;
  BUILDING_NAME?: string;
  BUILDING_ADDRESS?: string;
  GRID_NOMINAL_V?: string;
  GRID_NOMINAL_HZ?: string;
  TELEGRAM_BUILDING_BOT_TOKEN?: string;
  TELEGRAM_BUILDING_WEBHOOK_SECRET?: string;
  TELEGRAM_BUILDING_GROUP_ID?: string;
  TELEGRAM_BUILDING_STATISTICS_URL?: string;
  TELEGRAM_ALERT_USER_IDS?: string;
}

/** The configured station ID, or null when it is not a positive integer. */
export const stationId = ({ DEYE_STATION_ID: id }: Pick<StationEnv, "DEYE_STATION_ID">): string | null => (isStationId(id) ? id : null);

export const stationZone = (env: Pick<StationEnv, "SITE_TIME_ZONE">) => selectSiteTimeZone(env.SITE_TIME_ZONE);

export function deyeConfig(env: StationEnv): DeyeConfig {
  const relay = env.DEYE_RELAY_URL ? { url: env.DEYE_RELAY_URL, key: relayKey(env.DEYE_APP_SECRET) } : null;
  return { baseUrl: env.DEYE_BASE_URL, relay, appId: env.DEYE_APP_ID, appSecret: env.DEYE_APP_SECRET,
    email: env.DEYE_EMAIL, password: env.DEYE_PASSWORD, companyId: env.DEYE_COMPANY_ID, stationId: Number(stationId(env)) };
}

function range(raw: string | undefined, min: number, max: number) {
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

/** Nominal grid voltage and frequency for diagnostics, when configured. */
export const gridNominal = (env: StationEnv) => ({ v: range(env.GRID_NOMINAL_V, 50, 1000), hz: range(env.GRID_NOMINAL_HZ, 40, 70) });

export interface OperatorSecrets { APP_PIN: string; SESSION_SECRET: string }

/** The PIN and session secret when both are fit for use; null turns operator sign-in off. */
export const operatorSecrets = ({ APP_PIN, SESSION_SECRET }: StationEnv): OperatorSecrets | null =>
  isPin(APP_PIN) && isSessionSecret(SESSION_SECRET) ? { APP_PIN, SESSION_SECRET } : null;
