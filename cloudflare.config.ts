import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { bindings, defineConfig, exports, triggers } from "cf/config";
import { API_ROOT } from "./src/shared/api.ts";

export const WORKER_NAME = "deyecloud-building";

/** The runtime the Worker is written for; the tests run in the same one (vitest.config.ts). */
export const runtime = { compatibilityDate: "2026-06-16", compatibilityFlags: ["nodejs_compat"] };
/** Browser reports one client address may send (src/worker/clientReport.ts). */
export const clientReportLimit = { limit: 30, period: 60 } as const;

export const requiredSecrets = [
  "DEYE_APP_ID",
  "DEYE_EMAIL",
  "DEYE_APP_SECRET",
  "DEYE_PASSWORD",
  "DEYE_STATION_ID",
  "APP_PIN",
  "SESSION_SECRET",
];

export const optionalSecrets = [
  "DEYE_COMPANY_ID",
  "BUILDING_NAME",
  "BUILDING_ADDRESS",
  "GRID_NOMINAL_V",
  "GRID_NOMINAL_HZ",
  "TELEGRAM_BUILDING_BOT_TOKEN",
  "TELEGRAM_BUILDING_WEBHOOK_SECRET",
  "TELEGRAM_BUILDING_GROUP_ID",
  "TELEGRAM_BUILDING_STATISTICS_URL",
  "TELEGRAM_ALERT_USER_IDS",
];

/** Modes that run on this computer: the dev server, and the built app of the browser tests. */
const isLocal = (mode?: string) => mode === "development" || mode === "preview";

/** Local work talks to the mock Deye (mock/) unless DEYE_BASE_URL names another; only a release reaches the real one. */
export const deyeBaseUrl = (mode?: string) =>
  isLocal(mode)
    ? process.env.DEYE_BASE_URL || "http://127.0.0.1:8788/v1.0"
    : "https://eu1-developer.deyecloud.com/v1.0";

function configuredSecrets(mode?: string) {
  const envFile = isLocal(mode) ? ".dev.vars" : ".env.vars";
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
    name: WORKER_NAME,
    entrypoint: "./src/worker/index.ts",
    ...runtime,
    observability: { enabled: true },
    // A path without a file reaches the Worker, which tells pages from missing files.
    assets: { notFoundHandling: "none", runWorkerFirst: [`${API_ROOT}*`] },
    exports: {
      default: exports.worker(),
      Station: exports.durableObject({ storage: "sqlite" }),
    },
    // Collection runs on the station's own alarm; this only restarts it if it was lost.
    triggers: [triggers.scheduled({ schedule: "*/30 * * * *" })],
    env: {
      SITE_TIME_ZONE: bindings.text("Europe/Kyiv"),
      DEYE_BASE_URL: bindings.text(deyeBaseUrl(mode)),
      ASSETS: bindings.assets(),
      CLIENT_REPORTS: bindings.rateLimit({ namespace: "1001", simple: clientReportLimit }),
      ...configuredSecrets(mode),
    },
  },
}));
