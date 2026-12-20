/* Test projects. Not vite.config.ts: that one loads the Cloudflare plugin for the app build.
   unit   — pure modules, and SQL on node:sqlite, in Node.
   worker — the Worker and the station object in the Workers runtime, against the mock Deye. */
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const define = { __APP_BUILD__: JSON.stringify("test") };

export default defineConfig({
  test: {
    projects: [
      {
        define,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts", "mock/**/*.test.ts"],
          exclude: ["src/**/*.worker.test.ts"],
        },
      },
      {
        define,
        plugins: [cloudflareTest({
          main: "./src/worker/index.ts",
          remoteBindings: false,
          miniflare: {
            compatibilityDate: "2026-06-16",
            compatibilityFlags: ["nodejs_compat"],
            durableObjects: { STATION: { className: "Station", useSQLite: true } },
            bindings: {
              SITE_TIME_ZONE: "Europe/Kyiv",
              DEYE_BASE_URL: "https://deye.mock/v1.0",
              DEYE_APP_ID: "app", DEYE_APP_SECRET: "secret", DEYE_EMAIL: "op@example.test", DEYE_PASSWORD: "pw",
              DEYE_STATION_ID: "1",
              APP_PIN: "123456",
              SESSION_SECRET: "test-session-secret-at-least-32-chars",
              TELEGRAM_BUILDING_BOT_TOKEN: "bot-token",
              TELEGRAM_BUILDING_WEBHOOK_SECRET: "hook-secret",
            },
            outboundService: "deye",
            workers: [{ name: "deye", modulesRoot: "./mock", modules: [{ type: "ESModule", path: "./mock/worker.mjs" }, { type: "ESModule", path: "./mock/deye.mjs" }] }],
          },
        })],
        test: {
          name: "worker",
          include: ["src/**/*.worker.test.ts"],
        },
      },
    ],
  },
});
