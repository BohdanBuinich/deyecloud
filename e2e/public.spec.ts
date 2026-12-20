import { expect, test } from "@playwright/test";

const hero = /Світло є|Світла немає/;

test("shows the building's state over the live socket, without polling", async ({ page }) => {
  const statusCalls: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/api/status")) statusCalls.push(r.url()); });
  const socket = page.waitForEvent("websocket", (ws) => ws.url().includes("/api/live?v=2"));
  await page.goto("/");
  await socket;
  await expect(page.getByText(hero)).toBeVisible();
  await expect(page.getByText(/\d+%/).first()).toBeVisible();
  await expect(page.getByText("Сьогодні")).toBeVisible();
  expect(statusCalls).toEqual([]);
});

test("falls back to HTTP when the socket is refused", async ({ page }) => {
  await page.routeWebSocket(/\/api\/live/, (ws) => ws.close());
  const status = page.waitForRequest((r) => r.url().includes("/api/status?v=2"));
  await page.goto("/");
  await status;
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
