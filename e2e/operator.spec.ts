import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { expect, test, type Page } from "@playwright/test";
import { uk } from "../src/client/i18n/messages.uk";

/** The PIN the local Worker is given. */
const { APP_PIN = "" } = parseEnv(readFileSync(".dev.vars", "utf8"));

async function signIn(page: Page) {
  await page.goto("/inverter");
  await page.getByRole("textbox", { name: /PIN оператора/ }).fill(APP_PIN);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Налаштування", exact: true })).toBeVisible();
}

test("the operator signs in, stays signed in and changes a setting", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await signIn(page);
  await page.reload();
  const open = page.getByRole("button", { name: "Налаштування", exact: true });
  await open.click();
  const dialog = page.getByRole("dialog");
  const low = dialog.getByLabel("Поріг низького заряду");
  await low.fill("90");
  await low.blur();
  await expect(dialog.getByText("Ціле число від 5 до 60")).toBeVisible();
  await low.fill("25");
  await dialog.getByRole("button", { name: "Зберегти" }).click();
  await expect(page.getByText("Налаштування збережено")).toBeVisible();
  await expect(dialog).toBeHidden();
  await open.click();
  await expect(low).toHaveValue("25");
  expect(pageErrors).toEqual([]);
});

test("the settings dialog keeps focus, and closes by Escape and by its backdrop", async ({ page }) => {
  await signIn(page);
  const open = page.getByRole("button", { name: "Налаштування", exact: true });
  const dialog = page.getByRole("dialog");
  await open.click();
  await expect(dialog.getByRole("heading", { name: "Налаштування" })).toBeFocused();
  const view = page.viewportSize()!;
  // On a phone it is a sheet over the full width of the bottom edge, once it has slid in.
  await expect.poll(async () => { const box = (await dialog.boundingBox())!; return Math.round(box.y + box.height); }).toBe(view.height);
  expect((await dialog.boundingBox())!.width).toBeCloseTo(view.width, 0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await page.mouse.click(view.width / 2, 10);
  await expect(dialog).toBeHidden();
});

test("the inverter overview and navigation fit the narrowest phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page);
  await expect(page.locator(".device-status")).toBeVisible(); // the card has its final height
  const button = (await page.getByRole("button", { name: "Налаштування", exact: true }).boundingBox())!;
  const name = (await page.locator(".device").boundingBox())!;
  expect(button.x).toBeGreaterThanOrEqual(name.x + name.width);
  expect(button.y + button.height / 2).toBeCloseTo(name.y + name.height / 2, 0);

  const battery = page.locator(".vital").filter({ hasText: uk["common.battery"] });
  await expect(battery.locator(".vital-aside")).toHaveText(/°C/);
  await expect(battery.locator(".vital-aside")).toBeVisible();

  const navigation = page.getByRole("navigation", { name: uk["inverter.navigation"] });
  expect(await navigation.evaluate((nav) => nav.scrollWidth <= nav.clientWidth)).toBe(true);
  const phases = navigation.getByRole("button", { name: uk["common.phases"] });
  await phases.click();
  await expect(phases).toHaveAttribute("aria-current", "true");
});
