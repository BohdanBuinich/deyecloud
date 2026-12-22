import { expect, test } from "@playwright/test";

const hero = /Світло є|Світла немає/;

test("shows the building's state over the live socket, without polling", async ({ page }) => {
  const statusCalls: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/api/status")) statusCalls.push(r.url()); });
  const socket = page.waitForEvent("websocket", (ws) => ws.url().includes("/api/live?v=3"));
  await page.goto("/");
  await socket;
  await expect(page.getByText(hero)).toBeVisible();
  await expect(page.getByText(/\d+%/).first()).toBeVisible();
  await expect(page.getByText("Сьогодні")).toBeVisible();
  expect(statusCalls).toEqual([]);
});

test("falls back to HTTP when the socket is refused", async ({ page }) => {
  await page.routeWebSocket(/\/api\/live/, (ws) => ws.close());
  const status = page.waitForRequest((r) => r.url().includes("/api/status?v=3"));
  await page.goto("/");
  await status;
  await expect(page.getByText(hero)).toBeVisible();
});

test("a page the server has outgrown says so, and its button loads the current one", async ({ page }) => {
  await page.routeWebSocket(/\/api\/live/, (ws) => ws.close());
  await page.route(/\/api\/status/, (route) => route.fulfill({ json: { t: "sync", build: "newer", something: "new" } }));
  await page.goto("/");
  await expect(page.getByText("Вийшла нова версія")).toBeVisible();
  await expect(page.getByText("Немає зв’язку")).toHaveCount(0);
  await page.unrouteAll();
  await page.getByRole("button", { name: "Оновити" , exact: true }).click();
  await expect(page.getByText(hero)).toBeVisible();
});

test("a returning page shows its saved day at once and asks only for what it lacks", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(hero)).toBeVisible();
  const socket = page.waitForEvent("websocket", (ws) => ws.url().includes("/api/live"));
  await page.reload();
  const ws = await socket;
  expect(ws.url()).toMatch(/[?&]date=\d{4}-\d{2}-\d{2}&after=\d+/);
});

test("History shows the day and the month", async ({ page }) => {
  await page.goto("/history");
  await expect(page.getByRole("button", { name: "День" })).toBeVisible();
  await page.getByRole("button", { name: "Місяць" }).click();
  await expect(page.getByText(/кВт·год за добу/)).toBeVisible();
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
  await toolbar.getByRole("button", { name: "Місяць" }).click();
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
  await expect(toolbar.getByRole("button", { name: "Рік" })).toBeInViewport();
  expect(pageErrors).toEqual([]);
});

test("the Inverter tab asks for the PIN and does not load the operator's screen", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (r) => { if (/InverterScreen/.test(r.url())) chunks.push(r.url()); });
  await page.goto("/inverter");
  await expect(page.getByText("Вхід для оператора")).toBeVisible();
  expect(chunks).toEqual([]);
});

test("switches the language without reloading", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(hero)).toBeVisible();
  await page.getByRole("button", { name: "Налаштування вигляду" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).or(page.getByText("English")).first().click();
  await expect(page.getByText(/^(Grid power on|No grid power)$/).first()).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
