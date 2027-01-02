/* What the browser tests do with a page of the app. */
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { expect, type Page, type Request } from "@playwright/test";
import { uk } from "../../src/client/i18n/messages.uk";
import { API } from "../../src/shared/api";
import type { Period } from "../../src/shared/contract/history";
import type { AppLocale } from "../../src/shared/locales/config";
import { STORAGE_KEYS } from "../../src/shared/page";

type Path = (typeof API)[keyof typeof API];

/** Matches the addresses of an endpoint, whatever they ask of it. */
export const to = (path: Path) => (url: URL) => url.pathname === path;
export const toHistory = (range: Period) => (url: URL) =>
  url.pathname === API.history && url.searchParams.get("range") === range;
export const asks = (request: Request, path: Path) => to(path)(new URL(request.url()));

/** The title of the main page once it shows the present. */
export const liveTitle = (page: Page) =>
  page.locator(".hero-title", { hasText: new RegExp(`^(${uk["now.gridOn"]}|${uk["now.gridOff"]})$`) });

export const speak = (page: Page, locale: AppLocale) =>
  page.addInitScript(([key, value]) => localStorage.setItem(key, value), [STORAGE_KEYS.language, locale] as const);

/** Makes the reading this device remembers older, at its next visit. */
export const ageSavedReading = (page: Page, seconds: number) =>
  page.addInitScript(
    ([key, age]) => {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null") as {
        status: { reading: { observedAt: number } | null };
      } | null;
      if (!saved?.status.reading) return;
      saved.status.reading.observedAt -= age;
      localStorage.setItem(key, JSON.stringify(saved));
    },
    [STORAGE_KEYS.station, seconds] as const,
  );

export const forgetStation = (page: Page) => page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEYS.station);

/** The PIN the local Worker is given. */
const { APP_PIN = "" } = parseEnv(readFileSync(".dev.vars", "utf8"));

/** Signs the operator in at an address of the Inverter screen. */
export async function signIn(page: Page, address = "/inverter") {
  await page.goto(address);
  await page.getByRole("textbox", { name: uk["auth.pinLabel"] }).fill(APP_PIN);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: uk["common.settings"], exact: true })).toBeVisible();
}
