/* The variables and secrets the station reads, and what they mean. */
import { selectSiteTimeZone } from "../../shared/siteTime";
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
export function stationId(env: Pick<StationEnv, "DEYE_STATION_ID">): string | null {
  const id = env.DEYE_STATION_ID;
  return id && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
}

export const stationZone = (env: Pick<StationEnv, "SITE_TIME_ZONE">) => selectSiteTimeZone(env.SITE_TIME_ZONE);

export function deyeConfig(env: StationEnv): DeyeConfig {
  return { baseUrl: env.DEYE_BASE_URL, relayUrl: env.DEYE_RELAY_URL, appId: env.DEYE_APP_ID, appSecret: env.DEYE_APP_SECRET,
    email: env.DEYE_EMAIL, password: env.DEYE_PASSWORD, companyId: env.DEYE_COMPANY_ID, stationId: Number(stationId(env)) };
}

function range(raw: string | undefined, min: number, max: number) {
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

/** Nominal grid voltage and frequency for diagnostics, when configured. */
export const gridNominal = (env: StationEnv) => ({ v: range(env.GRID_NOMINAL_V, 50, 1000), hz: range(env.GRID_NOMINAL_HZ, 40, 70) });

/** Operator sign-in needs a station, a secret of at least 32 characters and a 6–8 digit PIN. */
export function operatorReady(env: StationEnv): env is StationEnv & { APP_PIN: string; SESSION_SECRET: string } {
  return stationId(env) != null && (env.SESSION_SECRET?.length ?? 0) >= 32 && /^[0-9]{6,8}$/.test(env.APP_PIN ?? "");
}
