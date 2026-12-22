/* Browser tests of the public screens against the mock Deye (mock/), in the installed
   Chrome, on an empty station kept in memory. `npm run e2e`. The dev server needs .dev.vars (placeholders are fine: the
   Deye values go to the mock). */
import { defineConfig, devices } from "@playwright/test";

const PORT = 5198;

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: 0,
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel: "chrome", ...devices["Pixel 7"], locale: "uk-UA", timezoneId: "Europe/Kyiv" },
  webServer: { env: { STATION_STATE: "memory" }, command: `node mock/dev.mjs --port ${PORT}`, url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: false, timeout: 60_000, gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 } },
});
