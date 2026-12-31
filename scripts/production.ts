/* The production configuration in .env.vars, checked before anything uses it. */
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { optionalSecrets, requiredSecrets } from "../cloudflare.config.ts";
import { isPin, isSessionSecret, isStationId } from "../src/shared/requirements.ts";
import { WEBHOOK_PATH } from "../src/worker/telegram/endpoint.ts";

export const ENV_FILE = ".env.vars";

type Values = NodeJS.Dict<string>;

export interface Production {
  /** What the Worker is given. */
  secrets: Record<string, string>;
  /** The dashboard's origin. */
  origin: URL;
  pin: string;
  telegram: Telegram | null;
}

export interface Telegram {
  token: string;
  webhook: URL;
  webhookSecret: string;
  groupId?: string;
  /** What the group card's button opens. */
  statistics: URL;
}

function must(ok: boolean, problem: string): asserts ok {
  if (!ok) throw new Error(`${problem} (${ENV_FILE})`);
}

function httpsUrl(name: string, value: string | undefined): URL {
  const url = value ? URL.parse(value) : null;
  if (url?.protocol !== "https:" || url.username || url.password || url.hash)
    throw new Error(`Set ${name} to an HTTPS URL without credentials (${ENV_FILE}).`);
  return url;
}

function telegramConfig(values: Values, origin: URL): Telegram | null {
  const {
    TELEGRAM_BUILDING_BOT_TOKEN: token,
    TELEGRAM_BUILDING_WEBHOOK_SECRET: webhookSecret,
    TELEGRAM_BUILDING_GROUP_ID: groupId,
    TELEGRAM_BUILDING_STATISTICS_URL: statistics,
    TELEGRAM_ALERT_USER_IDS: recipients,
  } = values;
  if (!token && !webhookSecret && !recipients) return null;
  must(!!token && /^\d+:[\w-]+$/.test(token), "Set a valid TELEGRAM_BUILDING_BOT_TOKEN.");
  must(!!webhookSecret && /^[\w-]{1,256}$/.test(webhookSecret), "Set a valid TELEGRAM_BUILDING_WEBHOOK_SECRET.");
  return {
    token,
    webhookSecret,
    groupId,
    webhook: new URL(WEBHOOK_PATH, origin),
    statistics: statistics ? httpsUrl("TELEGRAM_BUILDING_STATISTICS_URL", statistics) : origin,
  };
}

export function parseProduction(text: string): Production {
  const values = parseEnv(text);
  const missing = requiredSecrets.filter((name) => !values[name] || values[name].startsWith("your_"));
  must(!missing.length, `Set ${missing.join(", ")}.`);
  const { APP_PIN: pin, SESSION_SECRET, DEYE_STATION_ID } = values;
  must(isPin(pin), "Set APP_PIN to 6–8 digits.");
  must(isSessionSecret(SESSION_SECRET), "Set SESSION_SECRET to at least 32 characters.");
  must(isStationId(DEYE_STATION_ID), "Set DEYE_STATION_ID to a positive integer.");
  const origin = httpsUrl("WORKER_URL", values.WORKER_URL);
  must(origin.href === `${origin.origin}/`, "Set WORKER_URL to the dashboard's origin, without a path.");
  const secrets = Object.fromEntries(
    [...requiredSecrets, ...optionalSecrets].flatMap((name) => (values[name] ? [[name, values[name]]] : [])),
  );
  return { secrets, origin, pin, telegram: telegramConfig(values, origin) };
}

export function readProduction(): Production {
  if (!existsSync(ENV_FILE))
    throw new Error(`Create ${ENV_FILE} from .dev.vars.example and configure it for production.`);
  return parseProduction(readFileSync(ENV_FILE, "utf8"));
}

/** Runs a script; what stops it is printed as one line. */
export async function main(script: () => Promise<void>): Promise<void> {
  try {
    await script();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
