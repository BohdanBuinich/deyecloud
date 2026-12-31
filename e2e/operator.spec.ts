import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { expect, test, type Page } from "@playwright/test";
import { uk } from "../src/client/i18n/messages.uk";

/** The PIN the local Worker is given. */
const { APP_PIN = "" } = parseEnv(readFileSync(".dev.vars", "utf8"));

async function signIn(page: Page) {
  await page.goto("/inverter");
  await page.getByRole("textbox", { name: uk["auth.pinLabel"] }).fill(APP_PIN);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: uk["common.settings"], exact: true })).toBeVisible();
}

test("the operator signs in, stays signed in and changes a setting", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await signIn(page);
  await page.reload();
  const open = page.getByRole("button", { name: uk["common.settings"], exact: true });
  await open.click();
  const dialog = page.getByRole("dialog");
  const low = dialog.getByLabel(uk["settings.lowCharge"]);
  await low.fill("90");
  await low.blur();
  await expect(dialog.getByText(uk["settings.lowChargeError"])).toBeVisible();
  await low.fill("25");
  await dialog.getByRole("button", { name: uk["settings.save"] }).click();
  await expect(page.getByText(uk["settings.saved"])).toBeVisible();
  await expect(dialog).toBeHidden();
  await open.click();
  await expect(low).toHaveValue("25");
  expect(pageErrors).toEqual([]);
});

test("the settings dialog keeps focus, and closes by Escape and by its backdrop", async ({ page }) => {
  await signIn(page);
  const open = page.getByRole("button", { name: uk["common.settings"], exact: true });
  const dialog = page.getByRole("dialog");
  await open.click();
  await expect(dialog.getByRole("heading", { name: uk["common.settings"] })).toBeFocused();
  const view = page.viewportSize()!;
  // On a phone it is a sheet over the full width of the bottom edge, once it has slid in.
  await expect
    .poll(async () => {
      const box = (await dialog.boundingBox())!;
      return Math.round(box.y + box.height);
    })
    .toBe(view.height);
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
  const button = (await page.getByRole("button", { name: uk["common.settings"], exact: true }).boundingBox())!;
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

test("the phase voltages stand in three equal cells that fill their tile", async ({ page }) => {
  await signIn(page);
  // A station just started may not have its first reading yet.
  await expect(async () => {
    await page.reload();
    await expect(page.locator(".grid-voltages")).toBeVisible({ timeout: 2000 });
  }).toPass();
  for (const width of [320, 412, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    // The text is measured, not its box: a box fills its cell wherever the text stands.
    const { row, cells } = await page.locator(".grid-voltages").evaluate((list) => {
      const edges = ({ left, right }: DOMRect) => ({ left, right });
      return {
        row: edges(list.getBoundingClientRect()),
        cells: [...list.children].map((cell) => {
          const text = document.createRange();
          text.selectNodeContents(cell.querySelector(".value")!);
          return { ...edges(cell.getBoundingClientRect()), text: edges(text.getBoundingClientRect()) };
        }),
      };
    });
    expect(cells).toHaveLength(3);
    expect(cells[0].left).toBeCloseTo(row.left, 0);
    expect(cells[2].right).toBeCloseTo(row.right, 0);
    for (const { left, right, text } of cells) {
      expect(right - left).toBeCloseTo(cells[0].right - cells[0].left, 0);
      expect(Math.abs(text.left + text.right - left - right) / 2).toBeLessThan(2);
      expect(text.left).toBeGreaterThan(left);
      expect(text.right).toBeLessThan(right);
    }
  }
});
