import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { bindings, defineConfig, triggers } from "cf/config";

export const requiredSecrets = [
  "DEYE_APP_ID", "DEYE_EMAIL", "DEYE_APP_SECRET", "DEYE_PASSWORD",
  "DEYE_STATION_ID", "APP_PIN", "SESSION_SECRET",
];

export const optionalSecrets = [
  "DEYE_COMPANY_ID", "DEYE_RELAY_URL", "BUILDING_NAME", "BUILDING_ADDRESS",
  "GRID_NOMINAL_V", "GRID_NOMINAL_HZ", "TELEGRAM_BUILDING_BOT_TOKEN",
  "TELEGRAM_BUILDING_WEBHOOK_SECRET", "TELEGRAM_BUILDING_GROUP_ID",
  "TELEGRAM_BUILDING_STATISTICS_URL", "TELEGRAM_ALERT_USER_IDS",
];

function configuredSecrets(mode?: string) {
  const envFile = mode === "development" ? ".dev.vars" : ".env.vars";
  let values: ReturnType<typeof parseEnv> = {};
  try {
    values = parseEnv(readFileSync(new URL(envFile, import.meta.url), "utf8"));
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  const names = [...requiredSecrets, ...optionalSecrets.filter((name) => values[name])];
  return Object.fromEntries(names.map((name) => [name, bindings.secret()]));
}

export default defineConfig(({ mode }) => ({
  worker: {
    name: "deyecloud-building",
    entrypoint: "./src/worker/index.ts",
    compatibilityDate: "2026-06-16",
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: true },
    assets: { notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*"] },
    triggers: [triggers.scheduled({ schedule: "*/2 * * * *" })],
    env: {
      SITE_TIME_ZONE: bindings.text("Europe/Kyiv"),
      DEYE_BASE_URL: bindings.text("https://eu1-developer.deyecloud.com/v1.0"),
      DB: bindings.d1({ name: "deye-monitor-building", id: "f582179f-d6f6-4444-b58e-de54387b1a82" }),
      ASSETS: bindings.assets(),
      ...configuredSecrets(mode),
    },
  },
}));
