/* The address keeps the place: reloads, Back and links to a day, a month or a section. */
import { expect, test } from "@playwright/test";
import { uk } from "../src/client/i18n/messages.uk";
import { signIn } from "./support/page";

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
