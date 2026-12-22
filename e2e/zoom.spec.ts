import { expect, test, type Page } from "@playwright/test";

const scale = (page: Page) => page.evaluate(() => visualViewport!.scale);

async function pinch(page: Page, scaleFactor = 2) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.synthesizePinchGesture", { x: 200, y: 400, scaleFactor, gestureSourceType: "touch" });
}

/** By script, as a zoomed page has moved its buttons. */
async function toggleZoom(page: Page) {
  const menu = page.locator("[aria-haspopup=menu]");
  await menu.evaluate((button: HTMLElement) => button.click());
  await page.getByRole("menuitemcheckbox", { name: "Масштабування жестом" }).evaluate((item: HTMLElement) => item.click());
  await menu.evaluate((button: HTMLElement) => button.click());
}

test("the page zooms only once the menu allows it, and can still be pinched back when it no longer does", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/Світло є|Світла немає/)).toBeVisible();
  await pinch(page);
  await page.touchscreen.tap(200, 300);
  await page.touchscreen.tap(200, 300);
  expect(await scale(page)).toBe(1);

  await toggleZoom(page);
  await pinch(page);
  expect(await scale(page)).toBeGreaterThan(1.5);

  await toggleZoom(page);
  await expect.poll(async () => { await pinch(page, 0.3); return scale(page); }).toBe(1);
  await pinch(page);
  expect(await scale(page)).toBe(1);
});
