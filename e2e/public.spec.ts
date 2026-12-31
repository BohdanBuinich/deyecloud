import { expect, test } from "@playwright/test";
import { en } from "../src/client/i18n/messages.en";
import { uk } from "../src/client/i18n/messages.uk";
import { API } from "../src/shared/api";
import { localeSettings } from "../src/shared/locales/config";
import { asks, liveTitle, to } from "./support/page";

test("shows the building's state over the live socket, without polling", async ({ page }) => {
  const statusCalls: string[] = [];
  page.on("request", (r) => {
    if (asks(r, API.status)) statusCalls.push(r.url());
  });
  const socket = page.waitForEvent("websocket", (ws) => to(API.live)(new URL(ws.url())));
  await page.goto("/");
  await socket;
  await expect(liveTitle(page)).toBeVisible();
  await expect(page.getByText(/\d+%/).first()).toBeVisible();
  await expect(page.getByText(uk["common.today"])).toBeVisible();
  expect(statusCalls).toEqual([]);
});

test("falls back to HTTP when the socket is refused", async ({ page }) => {
  await page.routeWebSocket(to(API.live), (ws) => ws.close());
  const status = page.waitForRequest((r) => asks(r, API.status));
  await page.goto("/");
  await status;
  await expect(liveTitle(page)).toBeVisible();
});

test("a returning page shows its saved day at once and asks only for what it lacks", async ({ page }) => {
  await page.goto("/");
  await expect(liveTitle(page)).toBeVisible();
  const socket = page.waitForEvent("websocket", (ws) => to(API.live)(new URL(ws.url())));
  await page.reload();
  const ws = await socket;
  expect(ws.url()).toMatch(/[?&]date=\d{4}-\d{2}-\d{2}&after=\d+/);
});

test("History shows the day and the month", async ({ page }) => {
  await page.goto("/history");
  await expect(page.getByRole("button", { name: uk["period.day"], exact: true })).toBeVisible();
  await page.getByRole("button", { name: uk["period.month"], exact: true }).click();
  await expect(page.getByText(`${uk["unit.kwh"]} ${uk["period.perDay"]}`)).toBeVisible();
});

test("History keeps the period controls aligned with their cards on desktop and mobile", async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/history");
  const toolbar = page.locator(".history-bar");
  const periods = toolbar.getByRole("group");
  const date = toolbar.locator(".stepper");
  const cards = page.locator(".history-content > .card");
  await toolbar.getByRole("button", { name: uk["period.month"], exact: true }).click();
  // The placeholder has two cards as well, and the month replaces them.
  await expect(page.getByRole("heading", { name: uk["period.longestOutages"] })).toBeVisible();
  await expect(cards).toHaveCount(2);

  const chartBox = (await cards.first().boundingBox())!;
  const sideBox = (await cards.last().boundingBox())!;
  const periodsBox = (await periods.boundingBox())!;
  const dateBox = (await date.boundingBox())!;
  expect(periodsBox.x).toBeCloseTo(chartBox.x, 0);
  expect(periodsBox.width).toBeCloseTo(chartBox.width, 0);
  expect(dateBox.x).toBeCloseTo(sideBox.x, 0);
  expect(dateBox.width).toBeCloseTo(sideBox.width, 0);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobilePeriods = (await periods.boundingBox())!;
  const mobileDate = (await date.boundingBox())!;
  expect(mobileDate.y).toBeGreaterThanOrEqual(mobilePeriods.y + mobilePeriods.height);
  expect(mobileDate.width).toBeCloseTo(mobilePeriods.width, 0);
  await expect(toolbar.getByRole("button", { name: uk["period.year"], exact: true })).toBeInViewport();
  expect(pageErrors).toEqual([]);
});

test("the Inverter tab asks for the PIN and does not load the operator's screen", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (r) => {
    if (/InverterScreen/.test(r.url())) chunks.push(r.url());
  });
  await page.goto("/inverter");
  await expect(page.getByText(uk["auth.title"])).toBeVisible();
  expect(chunks).toEqual([]);
});

test("switches the language without reloading", async ({ page }) => {
  await page.goto("/");
  await expect(liveTitle(page)).toBeVisible();
  await page.getByRole("button", { name: uk["app.settings"] }).click();
  await page.getByRole("menuitemradio", { name: localeSettings.en.name }).click();
  await expect(page.getByText(new RegExp(`^(${en["now.gridOn"]}|${en["now.gridOff"]})$`)).first()).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
