/* Test projects. Not vite.config.ts: that one loads the Cloudflare plugin for the app build.
   unit   — pure modules, and SQL on node:sqlite, in Node.
   ui     — components in happy-dom with Testing Library.
   worker — the Worker and the station object in the Workers runtime, against the mock Deye. */
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { readFileSync } from "node:fs";
import { transformWithOxc } from "vite";
import { defineConfig } from "vitest/config";
import { clientReportLimit, runtime } from "./cloudflare.config.ts";
import { MESSAGE_TABLES, precompiledMessages } from "./tools/messages.ts";

/** The mock runs inside the Workers runtime, which takes JavaScript. */
const mockPath = "mock/deye.ts";
const { code: mockDeye } = await transformWithOxc(readFileSync(mockPath, "utf8"), mockPath);
const define = { __APP_BUILD__: JSON.stringify("test") };
const client = {
  plugins: [precompiledMessages(MESSAGE_TABLES)],
  oxc: { jsx: { runtime: "automatic" as const, importSource: "preact" } },
};

export default defineConfig({
  test: {
    projects: [
      {
        define,
        ...client,
        test: {
          name: "unit",
          environment: "node",
          include: ["*.test.ts", "src/**/*.test.ts", "mock/**/*.test.ts", "tools/**/*.test.ts", "scripts/**/*.test.ts"],
          exclude: ["src/**/*.worker.test.ts"],
        },
      },
      {
        define,
        ...client,
        test: {
          name: "ui",
          environment: "happy-dom",
          include: ["src/client/**/*.ui.test.tsx"],
        },
      },
      {
        define,
        plugins: [
          cloudflareTest({
            main: "./src/worker/index.ts",
            remoteBindings: false,
            miniflare: {
              ...runtime,
              durableObjects: { STATION: { className: "Station", useSQLite: true } },
              ratelimits: { CLIENT_REPORTS: { namespace_id: "1001", simple: clientReportLimit } },
              bindings: {
                SITE_TIME_ZONE: "Europe/Kyiv",
                DEYE_BASE_URL: "https://deye.mock/v1.0",
                DEYE_APP_ID: "app",
                DEYE_APP_SECRET: "secret",
                DEYE_EMAIL: "op@example.test",
                DEYE_PASSWORD: "pw",
                DEYE_STATION_ID: "1",
                APP_PIN: "123456",
                SESSION_SECRET: "test-session-secret-at-least-32-chars",
                TELEGRAM_BUILDING_BOT_TOKEN: "bot-token",
                TELEGRAM_BUILDING_WEBHOOK_SECRET: "hook-secret",
              },
              outboundService: "deye",
              workers: [{ name: "deye", modules: [{ type: "ESModule", path: "deye.mjs", contents: mockDeye }] }],
            },
          }),
        ],
        test: {
          name: "worker",
          include: ["src/**/*.worker.test.ts"],
        },
      },
    ],
  },
});
