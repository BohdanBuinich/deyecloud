/* Browser tests in the installed Chrome: `npm run e2e`. The screens run on the dev server
   with the mock Deye (mock/) and an empty station kept in memory; the opening of
   the app, updates and the service worker run on the built app, against the same mock. Both
   need .dev.vars (placeholders are fine: the Deye values go to the mock). */
import { defineConfig, devices } from "@playwright/test";

const PORT = 5198,
  PREVIEW_PORT = 5199;
export const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

const server = (command: string, url: string) => ({
  command,
  url,
  env: { STATION_STATE: "memory" },
  reuseExistingServer: false,
  timeout: 60_000,
  gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 } as const,
});

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: "chrome",
    ...devices["Pixel 7"],
    locale: "uk-UA",
    timezoneId: "Europe/Kyiv",
  },
  webServer: [
    server(`node mock/dev.ts --port ${PORT}`, `http://127.0.0.1:${PORT}/`),
    server(`npm run preview -- --port ${PREVIEW_PORT}`, PREVIEW_URL),
  ],
});
