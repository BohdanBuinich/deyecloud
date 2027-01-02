/* The address keeps the place: reloads, Back and links to a day, a month or a section. */
import { expect, test } from "@playwright/test";
import { uk } from "../src/client/i18n/messages.uk";
import type { MonthHistory } from "../src/shared/contract";
import { signIn, toHistory } from "./support/page";

test("a month opens its days, and Back returns to the month", async ({ page }) => {
  await page.route(toHistory("month"), (route) => {
    const date = new URL(route.request().url()).searchParams.get("date")!;
    const row = { day: `${date.slice(0, 7)}-01`, use: 20, buy: 14, charge: 0, discharge: 6 };
    return route.fulfill({
      json: { date, points: [{ ...row, outage_min: 90, known_min: 1440 }] } satisfies MonthHistory,
    });
  });
  await page.goto("/history");
  const title = page.locator(".stepper b");
  await page.getByRole("button", { name: uk["period.month"], exact: true }).click();
  const thisMonth = (await title.textContent())!;
  await page.getByRole("button", { name: uk["period.previous"] }).click();
  await expect(title).not.toHaveText(thisMonth);
  const month = page.url();
  const monthTitle = (await title.textContent())!;
  const dayAddress = month.replace("/month/", "/day/");
  await page.reload();
  await expect(title).toHaveText(monthTitle);

  // The chart's readout, the ranking and the table all lead to the day.
  await page.locator("a.readout-title").click();
  await expect(page).toHaveURL(dayAddress);
  await expect(title).not.toHaveText(monthTitle);
  await page.goBack();
  await expect(title).toHaveText(monthTitle);
  await page.locator(".ranking").getByRole("link").click();
  await expect(page).toHaveURL(dayAddress);
  await page.goBack();
  await page.getByText(uk["chart.table"], { exact: true }).click();
  await page.getByRole("table").getByRole("link").click();
  await expect(page).toHaveURL(dayAddress);
});

test("stepping through days leaves one step for Back", async ({ page }) => {
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: uk["app.navigation"] });
  await navigation.getByRole("link", { name: uk["app.history"] }).click();
  const previous = page.getByRole("button", { name: uk["period.previous"] });
  await previous.click();
  await previous.click();
  await expect(page).toHaveURL(/\/history\/day\//);
  await page.goBack();
  await expect(page).toHaveURL(/:\d+\/$/);
});

test("a section of the Inverter screen survives the PIN, a reload and Back", async ({ page }) => {
  await signIn(page, "/inverter/battery");
  const sections = page.getByRole("navigation", { name: uk["inverter.navigation"] });
  const battery = sections.getByRole("link", { name: uk["common.battery"] });
  await expect(battery).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(battery).toHaveAttribute("aria-current", "page");

  await sections.getByRole("link", { name: uk["common.log"] }).click();
  await page.getByRole("button", { name: uk["common.alerts"], exact: true }).click();
  await expect(page).toHaveURL(/\/inverter\/log\/alerts$/);
  await page.goBack();
  await expect(battery).toHaveAttribute("aria-current", "page");
});

test("the chosen trend survives a reload", async ({ page }) => {
  await signIn(page, "/inverter/trends");
  await page.getByRole("button", { name: uk["common.grid"], exact: true }).click();
  await page.getByRole("button", { name: uk["trend.lastWeek"], exact: true }).click();
  await expect(page).toHaveURL(/\/inverter\/trends\/grid\/7$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: uk["trend.gridVoltage"] })).toBeVisible();
});

test("an unknown address opens the nearest screen", async ({ page }) => {
  await page.goto("/history/month/2026-02-30");
  await expect(page).toHaveURL(/\/history\/month$/);
});
