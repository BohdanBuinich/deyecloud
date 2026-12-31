/* Browser tests run against one built app, with the mock inverter and an in-memory
   station. The Worker still needs local .dev.vars with placeholder credentials. */
import { defineConfig, devices } from "@playwright/test";

const PORT = 5199;
export const PREVIEW_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: PREVIEW_URL,
    channel: "chrome",
    ...devices["Pixel 7"],
    locale: "uk-UA",
    timezoneId: "Europe/Kyiv",
  },
  webServer: {
    command: `npm run preview -- --port ${PORT} --strictPort`,
    url: PREVIEW_URL,
    env: { STATION_STATE: "memory", DEYE_BASE_URL: "", FORCE_COLOR: process.env.NO_COLOR ? "0" : "1" },
    reuseExistingServer: false,
    timeout: 60_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
  },
});
